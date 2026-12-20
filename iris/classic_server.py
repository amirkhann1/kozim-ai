"""Iris (Mac design) — local server for the original Mac site, powered by the v7 fundus model.

Serves site_classic/ (index.html, design.css, design.js from the Mac app) at http://127.0.0.1:8780
and implements the API that page expects (/api/status, /api/register, /api/login, /api/analyze,
/api/studies, /api/trends, /api/profile, ...). Accounts, images and history live only in
iris_data/classic.db + iris_data/classic/. Research prototype, not a medical device.
Run via "Iris.bat".
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import socket
import sqlite3
import sys
import threading
import time
import uuid
from contextlib import asynccontextmanager, contextmanager
from datetime import datetime, timezone
from pathlib import Path

import cv2
import numpy as np
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, Response

import model as M
from fundus_common import fov_crop_square

ROOT = M.ROOT
DATA = Path(os.environ.get("IRIS_DATA", ROOT / "iris_data"))
SITE = Path(os.environ.get("IRIS_CLASSIC_SITE", ROOT / "site_classic"))
DB_PATH = DATA / "classic.db"
FILES = DATA / "classic"
PORT = int(os.environ.get("IRIS_PORT", "8780"))
SESSION_DAYS = 30
COOKIE = "iris_session"
MAX_FILE = 25 * 1024 * 1024
PAGES = {"/", "/problem", "/analysis", "/articles", "/cabinet"}

# model output -> ids the Mac page already knows (names, explanations, trend labels)
CLASS_MAP = {
    "dr_referable": ("dr_referable", "dr_referable"),
    "dr": ("diabetic_retinopathy", "dr"),
    "glaucoma": ("glaucoma", "glaucoma"),
    "amd": ("amd", "amd_fundus"),
    "myopia_pathologic": ("myopia", "pathological_myopia"),
    "drusen": ("drusen", "drusen"),
    "vascular_occlusion": ("rvo", "rvo_fundus"),
    "retinitis": ("retinitis", "retinitis"),
}
STUDY_NAMES = {"fundus_color": "Цветное глазное дно", "fundus_mono": "Монохромное глазное дно"}
ENABLED_TYPES = ["auto", "fundus_color", "fundus_mono"]

an: M.Analyzer | None = None
gpu_lock = threading.Lock()
GATE: dict | None = None
_feat: dict = {}


def load_gate():
    """'Is this a fundus photo?' filter: logistic regression on the v7 model's own 768-d features (eye_gate.json)."""
    global GATE
    path = Path(__file__).with_name("eye_gate.json")
    if path.exists():
        g = json.loads(path.read_text(encoding="utf-8"))
        GATE = {k: np.array(g[k], np.float32) for k in ("mean", "scale", "coef")}
        GATE.update(intercept=float(g["intercept"]), reject=float(g["reject_below"]), warn=float(g["warn_below"]))
        an.model.classifier[2].register_forward_pre_hook(lambda m, i: _feat.__setitem__("f", i[0].detach()))
        print("[iris] eye filter on", flush=True)
    else:
        print("[iris] eye filter file missing: every photo will be analysed", flush=True)


def fundus_score() -> float | None:
    """P(photo is a fundus image), from the features of the last forward pass (first, unflipped item)."""
    if GATE is None or "f" not in _feat:
        return None
    f = _feat["f"][0].float().cpu().numpy()
    z = float(((f - GATE["mean"]) / GATE["scale"]) @ GATE["coef"] + GATE["intercept"])
    return 1.0 / (1.0 + np.exp(-z))


class ApiError(Exception):
    def __init__(self, status: int, message: str):
        self.status, self.message = status, message


# ----------------------------------------------------------------------------- database
SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  patient_name TEXT NOT NULL DEFAULT '',
  iin TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  birth_date TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS studies (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  study_type TEXT NOT NULL,
  study_name TEXT NOT NULL,
  patient_label TEXT NOT NULL,
  eye_side TEXT NOT NULL,
  study_date TEXT NOT NULL DEFAULT '',
  study_location TEXT NOT NULL DEFAULT '',
  result_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cstudies_user ON studies(user_id, created_at);
CREATE TABLE IF NOT EXISTS patients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  birth_date TEXT NOT NULL DEFAULT '',
  sex TEXT NOT NULL DEFAULT '',
  diabetes INTEGER NOT NULL DEFAULT 0,
  phone TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE(user_id, code)
);
"""


@contextmanager
def db():
    con = sqlite3.connect(DB_PATH, timeout=10)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    try:
        yield con
        con.commit()
    finally:
        con.close()


def init_db():
    DATA.mkdir(parents=True, exist_ok=True)
    FILES.mkdir(exist_ok=True)
    with db() as con:
        con.executescript(SCHEMA)
        con.execute("PRAGMA journal_mode = WAL")
        cols = {r["name"] for r in con.execute("PRAGMA table_info(studies)")}
        for name, ddl in (("review_json", "TEXT NOT NULL DEFAULT '{}'"), ("status", "TEXT NOT NULL DEFAULT 'ai'"),
                          ("reviewed_at", "TEXT NOT NULL DEFAULT ''")):
            if name not in cols:
                con.execute(f"ALTER TABLE studies ADD COLUMN {name} {ddl}")
        # every observation code used in a study gets a patient card
        con.execute("INSERT OR IGNORE INTO patients (user_id, code, created_at) "
                    "SELECT user_id, patient_label, MIN(created_at) FROM studies GROUP BY user_id, patient_label")


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


# ----------------------------------------------------------------------------- auth
def hash_password(pw: str) -> str:
    salt = secrets.token_bytes(16)
    h = hashlib.scrypt(pw.encode(), salt=salt, n=2 ** 14, r=8, p=1, dklen=32)
    return f"scrypt$16384$8$1${salt.hex()}${h.hex()}"


def check_password(pw: str, stored: str) -> bool:
    try:
        _, n, r, p, salt, h = stored.split("$")
        got = hashlib.scrypt(pw.encode(), salt=bytes.fromhex(salt), n=int(n), r=int(r), p=int(p), dklen=32)
        return hmac.compare_digest(got.hex(), h)
    except Exception:
        return False


def token_hash(tok: str) -> str:
    return hashlib.sha256(tok.encode()).hexdigest()


def public_user(row) -> dict:
    return {"id": row["id"], "email": row["email"], "display_name": row["display_name"],
            "patient_name": row["patient_name"], "iin": row["iin"], "phone": row["phone"],
            "birth_date": row["birth_date"], "city": row["city"],
            "settings": json.loads(row["settings_json"] or "{}"),
            "mode": json.loads(row["settings_json"] or "{}").get("cabinet_mode", "patient")}


def current_user(request: Request):
    tok = request.cookies.get(COOKIE)
    if not tok:
        return None
    with db() as con:
        row = con.execute("SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id "
                          "WHERE s.token_hash = ? AND s.expires_at > ?", (token_hash(tok), time.time())).fetchone()
    return row


def require_user(request: Request):
    row = current_user(request)
    if row is None:
        raise ApiError(401, "Войдите в кабинет, чтобы продолжить")
    return row


def start_session(user_id: int, resp: JSONResponse) -> JSONResponse:
    tok = secrets.token_urlsafe(32)
    with db() as con:
        con.execute("DELETE FROM sessions WHERE expires_at < ?", (time.time(),))
        con.execute("INSERT INTO sessions VALUES (?,?,?)", (token_hash(tok), user_id, time.time() + SESSION_DAYS * 86400))
    resp.set_cookie(COOKIE, tok, max_age=SESSION_DAYS * 86400, httponly=True, samesite="lax", path="/")
    return resp


EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def clean(v, limit=200) -> str:
    return str(v or "").strip()[:limit]


async def body(request: Request) -> dict:
    try:
        data = await request.json()
        return data if isinstance(data, dict) else {}
    except Exception:
        raise ApiError(400, "Некорректный запрос")


# ----------------------------------------------------------------------------- app
@asynccontextmanager
async def lifespan(app: FastAPI):
    global an
    init_db()
    run = M.find_run()
    print(f"[iris] loading model {run.name} ...", flush=True)
    an = M.Analyzer(run)
    print(f"[iris] model ready on {an.meta['device']}", flush=True)
    load_gate()
    print(f"[iris] open http://127.0.0.1:{PORT}", flush=True)
    yield


app = FastAPI(title="Iris (Mac design) — Kozim AI", lifespan=lifespan, docs_url="/docs")


@app.exception_handler(ApiError)
async def api_error(request: Request, exc: ApiError):
    return JSONResponse({"message": exc.message}, status_code=exc.status)


@app.exception_handler(Exception)
async def any_error(request: Request, exc: Exception):
    print(f"[iris] error on {request.url.path}: {exc!r}", flush=True)
    return JSONResponse({"message": "Внутренняя ошибка сервера. Подробности — в окне Iris."}, status_code=500)


@app.get("/api/status")
def status():
    return {"status": "ok", "diagnostic_models": len(CLASS_MAP), "device": "GPU" if an.device.type == "cuda" else "CPU",
            "device_name": an.meta["device"], "model_run": an.meta["run"], "storage_mode": "local",
            "enabled_study_types": ENABLED_TYPES, "study_types": list(STUDY_NAMES), "pilot_access_required": False}


@app.post("/api/register")
async def register(request: Request):
    d = await body(request)
    name, email, pw = clean(d.get("display_name"), 80), clean(d.get("email"), 200).lower(), str(d.get("password") or "")
    if not name:
        raise ApiError(422, "Укажите имя")
    if not EMAIL_RE.match(email):
        raise ApiError(422, "Проверьте адрес почты")
    if len(pw) < 10:
        raise ApiError(422, "Пароль должен быть не короче 10 символов")
    with db() as con:
        if con.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
            raise ApiError(409, "Аккаунт с этой почтой уже есть. Войдите.")
        mode = "doctor" if d.get("role") == "doctor" else "patient"
        cur = con.execute("INSERT INTO users (email, password_hash, display_name, settings_json, created_at) "
                          "VALUES (?,?,?,?,?)", (email, hash_password(pw), name,
                                                 json.dumps({"cabinet_mode": mode}), now_iso()))
        row = con.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()
    return start_session(row["id"], JSONResponse({"status": "ok", "user": public_user(row)}))


@app.post("/api/login")
async def login(request: Request):
    d = await body(request)
    email, pw = clean(d.get("email"), 200).lower(), str(d.get("password") or "")
    with db() as con:
        row = con.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
    if row is None or not check_password(pw, row["password_hash"]):
        raise ApiError(400, "Неверная почта или пароль")
    return start_session(row["id"], JSONResponse({"status": "ok", "user": public_user(row)}))


@app.post("/api/logout")
def logout(request: Request):
    tok = request.cookies.get(COOKIE)
    if tok:
        with db() as con:
            con.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash(tok),))
    resp = JSONResponse({"status": "ok"})
    resp.delete_cookie(COOKIE, path="/")
    return resp


@app.get("/api/me")
def me(request: Request):
    row = current_user(request)
    return {"user": public_user(row) if row else None}


@app.post("/api/verify-email")
@app.post("/api/resend-code")
def no_email_verification():
    raise ApiError(400, "Подтверждение почты в локальной версии не требуется. Просто войдите.")


@app.post("/api/profile")
async def profile(request: Request):
    u = require_user(request)
    d = await body(request)
    name = clean(d.get("display_name"), 80)
    iin = re.sub(r"\D", "", str(d.get("iin") or ""))
    birth = clean(d.get("birth_date"), 10)
    if not name:
        raise ApiError(422, "Имя владельца не может быть пустым")
    if iin and len(iin) != 12:
        raise ApiError(422, "ИИН должен состоять из 12 цифр")
    if birth and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", birth):
        raise ApiError(422, "Проверьте дату рождения")
    with db() as con:
        con.execute("UPDATE users SET display_name=?, patient_name=?, iin=?, phone=?, birth_date=?, city=? WHERE id=?",
                    (name, clean(d.get("patient_name"), 120), iin, clean(d.get("phone"), 30), birth,
                     clean(d.get("city"), 80), u["id"]))
        row = con.execute("SELECT * FROM users WHERE id = ?", (u["id"],)).fetchone()
    return {"user": public_user(row)}


@app.post("/api/settings")
async def settings(request: Request):
    u = require_user(request)
    d = await body(request)
    s = json.loads(u["settings_json"] or "{}")       # merge: only the keys that were sent change
    if "language" in d:
        s["language"] = d["language"] if d["language"] in ("ru", "kk", "en") else "ru"
    for k in ("research_updates", "compact_results"):
        if k in d:
            s[k] = bool(d[k])
    if "cabinet_mode" in d:
        s["cabinet_mode"] = "doctor" if d["cabinet_mode"] == "doctor" else "patient"
    for k, limit in (("clinic", 120), ("specialty", 80)):
        if k in d:
            s[k] = clean(d[k], limit)
    with db() as con:
        con.execute("UPDATE users SET settings_json=? WHERE id=?", (json.dumps(s), u["id"]))
        row = con.execute("SELECT * FROM users WHERE id = ?", (u["id"],)).fetchone()
    return {"user": public_user(row)}


@app.post("/api/change-password")
async def change_password(request: Request):
    u = require_user(request)
    d = await body(request)
    if not check_password(str(d.get("current_password") or ""), u["password_hash"]):
        raise ApiError(400, "Текущий пароль указан неверно")
    new = str(d.get("new_password") or "")
    if len(new) < 10:
        raise ApiError(422, "Новый пароль должен быть не короче 10 символов")
    with db() as con:
        con.execute("UPDATE users SET password_hash=? WHERE id=?", (hash_password(new), u["id"]))
        con.execute("DELETE FROM sessions WHERE user_id=?", (u["id"],))
    resp = JSONResponse({"status": "ok"})
    resp.delete_cookie(COOKIE, path="/")
    return resp


@app.post("/api/delete-account")
async def delete_account(request: Request):
    u = require_user(request)
    d = await body(request)
    if clean(d.get("email"), 200).lower() != u["email"]:
        raise ApiError(400, "Почта не совпадает с почтой аккаунта")
    if not check_password(str(d.get("password") or ""), u["password_hash"]):
        raise ApiError(400, "Пароль указан неверно")
    if clean(d.get("confirmation"), 20).upper() != "УДАЛИТЬ":
        raise ApiError(400, "Введите слово УДАЛИТЬ для подтверждения")
    with db() as con:
        ids = [r["id"] for r in con.execute("SELECT id FROM studies WHERE user_id=?", (u["id"],))]
        con.execute("DELETE FROM users WHERE id=?", (u["id"],))
    for sid in ids:
        shutil.rmtree(FILES / sid, ignore_errors=True)
    resp = JSONResponse({"status": "ok"})
    resp.delete_cookie(COOKIE, path="/")
    return resp


# ----------------------------------------------------------------------------- analysis
def decode_image(item: dict) -> tuple[np.ndarray, bytes]:
    data = str((item or {}).get("data") or "")
    if data.startswith("data:application/pdf") or str(item.get("filename", "")).lower().endswith(".pdf"):
        raise ApiError(422, "PDF пока не поддерживается в этой версии. Загрузите снимок в PNG или JPG.")
    if "," in data:
        data = data.split(",", 1)[1]
    try:
        raw = base64.b64decode(data, validate=False)
    except Exception:
        raise ApiError(422, "Не удалось прочитать файл снимка")
    if len(raw) > MAX_FILE:
        raise ApiError(413, "Один файл не должен превышать 25 МБ")
    img = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
    if img is None or min(img.shape[:2]) < 64:
        raise ApiError(422, "Файл не похож на изображение. Используйте PNG, JPG или WEBP.")
    return img, raw


def is_monochrome(img: np.ndarray) -> bool:
    small = cv2.resize(img, (128, 128), interpolation=cv2.INTER_AREA).astype(np.int16)
    return float(np.abs(small[..., 0] - small[..., 2]).mean() + np.abs(small[..., 1] - small[..., 2]).mean()) < 6


def quality_report(q: dict) -> dict:
    warnings = []
    if not q["fov"]:
        warnings.append("не найдено круглое поле глазного дна — проверьте, что это снимок сетчатки")
    if q["brightness"] and q["brightness"] < 40:
        warnings.append("снимок слишком тёмный")
    elif q["brightness"] > 170:
        warnings.append("снимок пересвечен")
    if q["sharpness"] < 10 ** (0.2 + 0.55 * 0.5):
        warnings.append("снимок нечёткий")
    if q.get("forced"):
        warnings.insert(0, "фильтр не узнал в фото снимок глазного дна — анализ запущен вручную")
    elif q.get("unsure"):
        warnings.insert(0, "фото не очень похоже на типичный снимок глазного дна")
    if not warnings and q["score"] < 50:
        warnings.append("низкое техническое качество")
    label = f"Снимок (качество {q['score']}/100)"
    return {label: {"status": "warning" if warnings else "ok", "warnings": warnings, "score": q["score"]}}


def build_analyses(results: list[dict], study_id: str) -> list[dict]:
    out = []
    for r in results:
        if r["key"] not in CLASS_MAP:
            continue
        mid, info = CLASS_MAP[r["key"]]
        pct = round(r["prob"] * 100, 1)
        out.append({
            "id": mid, "info_key": info, "source_model": "fundus_multidisease", "name": r["name"],
            "percentage": pct, "threshold": round(r["threshold"], 3), "threshold_kind": "trigger",
            "result": "signs_detected" if r["detected"] else "no_signs",
            "uncertain": abs(r["prob"] - r["threshold"]) < 0.05,
            "heatmap": {"slot": "image", "png": f"/api/studies/{study_id}/cam/{r['key']}"},
            "_rank": (1 if r["detected"] else 0, r["prob"] / max(r["threshold"], 1e-6)),
        })
    out.sort(key=lambda a: a["_rank"], reverse=True)
    for a in out:
        a.pop("_rank")
    return out


URGENT = {"retinitis", "vascular_occlusion"}
REFER = {"dr_referable", "glaucoma", "amd"}


def summary_for(results: list[dict], normal: bool, q: dict) -> dict:
    found = [r for r in results if r["detected"] and r["key"] != "normal"]
    keys = {r["key"] for r in found}
    if "dr_referable" in keys:                     # the referable finding already covers plain DR
        found = [r for r in found if r["key"] != "dr"]
    found.sort(key=lambda r: r["prob"] / max(r["threshold"], 1e-6), reverse=True)
    names = [r["name"] for r in found]
    if not found and normal:
        level, title = "ok", "Признаков заболеваний не найдено"
        text = ("Модель не нашла признаков 8 заболеваний, которые она умеет оценивать. Это не исключает другие болезни: "
                "плановый осмотр офтальмолога раз в год, при диабете — по графику врача.")
    elif not found:
        level, title = "unclear", "Явных признаков не найдено, но и норму модель не подтвердила"
        text = "Покажите снимок офтальмологу, особенно если есть жалобы на зрение или диабет."
    elif keys & URGENT:
        level = "urgent"
        title = "Найдены признаки, которые стоит показать врачу как можно скорее"
        text = "Обратитесь к офтальмологу в ближайшие дни, а при внезапном ухудшении зрения — сразу."
    elif keys & REFER:
        level = "attention"
        title = "Найдены признаки, нужна консультация офтальмолога"
        text = "Запишитесь к офтальмологу в ближайшие недели и возьмите с собой этот отчёт."
    else:
        level = "attention"
        title = "Найдены признаки, которые стоит обсудить с офтальмологом"
        text = "Покажите снимок офтальмологу на ближайшем плановом приёме."
    if q.get("forced"):
        level, title = "unclear", "Результат ненадёжен: фото не похоже на снимок глазного дна"
        text = "Анализ запущен вручную. Оценки ниже нельзя использовать, пока не загружен настоящий снимок сетчатки."
    note = ""
    if q.get("unsure") and not q.get("forced"):
        note = ("Фото не похоже на типичный снимок глазного дна, поэтому результат может быть неверным. "
                "Проверьте, что загружен снимок сетчатки.")
    elif q["score"] < 50 or not q["fov"]:
        note = f"Качество снимка низкое ({q['score']}/100), поэтому результат менее надёжен. Лучше переснять."
    return {"level": level, "title": title, "text": text, "findings": names, "quality_note": note}


def comparison_for(con, user_id: int, label: str, eye: str, sid: str, analyses: list[dict]):
    prev = con.execute("SELECT * FROM studies WHERE user_id=? AND patient_label=? AND eye_side=? AND id<>? "
                       "ORDER BY created_at DESC LIMIT 1", (user_id, label, eye, sid)).fetchone()
    if prev is None:
        return None
    before = {a["id"]: a["percentage"] for a in json.loads(prev["result_json"]).get("analyses", [])}
    changes = [{"model_id": a["id"], "delta_points": round(a["percentage"] - before[a["id"]], 1)}
               for a in analyses if a["id"] in before]
    return {"previous_study_id": prev["id"], "previous_created_at": prev["created_at"], "changes": changes,
            "warning": "Сравнивается оценка модели, а не диагноз. Для честной динамики снимки должны быть сделаны "
                       "одним прибором, по одному протоколу и для того же глаза."}


@app.post("/api/analyze")
async def analyze(request: Request):
    u = require_user(request)
    d = await body(request)
    stype = d.get("study_type") or "auto"
    if stype not in ENABLED_TYPES:
        return {"status": "study_type_unavailable",
                "message": "Этот тип исследования пока в разработке. Сейчас Iris анализирует цветные и монохромные "
                           "снимки глазного дна.", "suggested_study_type": "fundus_color",
                "suggested_study_name": STUDY_NAMES["fundus_color"]}
    label = clean(d.get("patient_label"), 60)
    if not label:
        raise ApiError(422, "Укажите код наблюдения")
    eye = d.get("eye_side") if d.get("eye_side") in ("left", "right", "both", "unknown") else "unknown"
    sdate = clean(d.get("study_date"), 10)
    if sdate and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", sdate):
        raise ApiError(422, "Проверьте дату исследования")
    images = d.get("images") or {}
    item = images.get("image") or next(iter(images.values()), None)
    if not item:
        raise ApiError(422, "Загрузите файл снимка")
    img, raw = decode_image(item)
    if stype == "auto":
        stype = "fundus_mono" if is_monochrome(img) else "fundus_color"

    sid = uuid.uuid4().hex[:16]
    with gpu_lock:
        _feat.clear()
        res = M.analyze_image(an, img)
        fscore = fundus_score()
    if fscore is not None and fscore < GATE["reject"] and not d.get("force_gate"):
        return {"status": "not_eye_image", "allow_force": True, "fundus_score": round(fscore, 3),
                "message": "Iris анализирует только снимки глазного дна (сетчатки), сделанные фундус-камерой или "
                           "насадкой. На этом фото сетчатки не видно, поэтому результат был бы бессмысленным. "
                           "Если вы уверены, что это снимок глазного дна, можно всё равно запустить анализ."}
    res["quality"]["fundus_score"] = fscore
    res["quality"]["forced"] = bool(fscore is not None and fscore < GATE["reject"])
    res["quality"]["unsure"] = bool(fscore is not None and fscore < GATE["warn"])
    folder = FILES / sid
    folder.mkdir(parents=True, exist_ok=True)
    ext = {"image/png": ".png", "image/webp": ".webp"}.get(str(item.get("data", ""))[5:15].split(";")[0], ".jpg")
    (folder / f"original{ext}").write_bytes(raw)
    cv2.imwrite(str(folder / "view.png"), res["view"])          # exact model input (512, after JPEG round-trip)
    side = max(img.shape[:2])
    cv2.imwrite(str(folder / "display.jpg"), fov_crop_square(img, int(min(1024, max(512, side)))),
                [cv2.IMWRITE_JPEG_QUALITY, 92])                   # same crop as the model -> heatmap aligns

    created = now_iso()
    analyses = build_analyses(res["results"], sid)
    study = {"id": sid, "created_at": created, "study_type": stype, "study_name": STUDY_NAMES[stype],
             "patient_label": label, "eye_side": eye, "image_count": 1}
    meta = {"study_date": sdate, "study_location": clean(d.get("study_location"), 120)}
    with db() as con:
        result = {"status": "ok", "study_name": STUDY_NAMES[stype], "study": study, "study_meta": meta,
                  "analyses": analyses, "quality": quality_report(res["quality"]),
                  "comparison": comparison_for(con, u["id"], label, eye, sid, analyses),
                  "summary": summary_for(res["results"], res["normal"], res["quality"]),
                  "model": {"run": an.meta["run"], "normal_detected": res["normal"],
                            "fundus_score": None if fscore is None else round(fscore, 3)}}
        con.execute("INSERT INTO studies (id, user_id, created_at, study_type, study_name, patient_label, eye_side, "
                    "study_date, study_location, result_json) VALUES (?,?,?,?,?,?,?,?,?,?)",
                    (sid, u["id"], created, stype, STUDY_NAMES[stype], label, eye, sdate, meta["study_location"],
                     json.dumps(result, ensure_ascii=False)))
        con.execute("INSERT OR IGNORE INTO patients (user_id, code, created_at) VALUES (?,?,?)", (u["id"], label, created))
    return result


def study_row(row, patient_name: str = "") -> dict:
    result = json.loads(row["result_json"])
    keys = row.keys()
    return {"id": row["id"], "created_at": row["created_at"], "study_type": row["study_type"],
            "study_name": row["study_name"], "patient_label": row["patient_label"], "eye_side": row["eye_side"],
            "image_count": 1, "study_meta": result.get("study_meta", {}), "result": result,
            "status": row["status"] if "status" in keys else "ai",
            "reviewed_at": row["reviewed_at"] if "reviewed_at" in keys else "",
            "review": json.loads(row["review_json"] or "{}") if "review_json" in keys else {},
            "patient_name": patient_name or (row["patient_name"] if "patient_name" in keys and row["patient_name"] else "")}


def own_study(request: Request, sid: str):
    u = require_user(request)
    with db() as con:
        row = con.execute("SELECT * FROM studies WHERE id=? AND user_id=?", (sid, u["id"])).fetchone()
    if row is None:
        raise ApiError(404, "Исследование не найдено")
    return row


@app.get("/api/studies")
def studies(request: Request, limit: int = 200):
    u = require_user(request)
    with db() as con:
        rows = con.execute("SELECT s.*, p.full_name AS patient_name FROM studies s LEFT JOIN patients p "
                           "ON p.user_id = s.user_id AND p.code = s.patient_label WHERE s.user_id=? "
                           "ORDER BY s.created_at DESC, s.rowid DESC LIMIT ?", (u["id"], max(1, min(limit, 1000)))).fetchall()
    return {"studies": [study_row(r) for r in rows]}


@app.get("/api/studies/{sid}")
def study(request: Request, sid: str):
    row = own_study(request, sid)
    return {"study": study_row(row, patient_for(row["user_id"], row["patient_label"]).get("full_name", ""))}


def patient_for(user_id: int, code: str) -> dict:
    with db() as con:
        r = con.execute("SELECT * FROM patients WHERE user_id=? AND code=?", (user_id, code)).fetchone()
    return dict(r) if r else {}


MODEL_IDS = {mid for mid, _ in CLASS_MAP.values()}
ID_TO_CLASS = {mid: cls for cls, (mid, _) in CLASS_MAP.items()}


@app.post("/api/studies/{sid}/review")
async def review_study(request: Request, sid: str):
    u = require_user(request)
    row = own_study(request, sid)
    d = await body(request)
    verdicts = {k: v for k, v in (d.get("verdicts") or {}).items()
                if k in MODEL_IDS and v in ("confirmed", "rejected")}
    settings_ = json.loads(u["settings_json"] or "{}")
    final = bool(d.get("final"))
    review = {"verdicts": verdicts, "conclusion": clean(d.get("conclusion"), 3000),
              "recommendation": clean(d.get("recommendation"), 3000), "reviewer": u["display_name"],
              "clinic": settings_.get("clinic", ""), "specialty": settings_.get("specialty", ""), "updated_at": now_iso()}
    if final and not review["conclusion"]:
        raise ApiError(422, "Напишите заключение, прежде чем подписать")
    status = "reviewed" if final else "draft"
    with db() as con:
        con.execute("UPDATE studies SET review_json=?, status=?, reviewed_at=? WHERE id=?",
                    (json.dumps(review, ensure_ascii=False), status, now_iso() if final else "", row["id"]))
        row = con.execute("SELECT * FROM studies WHERE id=?", (row["id"],)).fetchone()
    return {"study": study_row(row, patient_for(u["id"], row["patient_label"]).get("full_name", ""))}


# ----------------------------------------------------------------------------- patients (doctor mode)
PATIENT_FIELDS = (("full_name", 120), ("birth_date", 10), ("sex", 10), ("phone", 30), ("notes", 2000))


def patient_payload(d: dict) -> dict:
    out = {k: clean(d.get(k), limit) for k, limit in PATIENT_FIELDS if k in d}
    if out.get("birth_date") and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", out["birth_date"]):
        raise ApiError(422, "Проверьте дату рождения")
    if "sex" in out and out["sex"] not in ("", "m", "f"):
        out["sex"] = ""
    if "diabetes" in d:
        out["diabetes"] = 1 if d.get("diabetes") else 0
    return out


def patients_list(user_id: int) -> list[dict]:
    with db() as con:
        pts = [dict(r) for r in con.execute("SELECT * FROM patients WHERE user_id=? ORDER BY code", (user_id,))]
        rows = con.execute("SELECT patient_label, created_at, status, result_json FROM studies WHERE user_id=? "
                           "ORDER BY created_at", (user_id,)).fetchall()
    agg: dict[str, dict] = {}
    for r in rows:
        a = agg.setdefault(r["patient_label"], {"n_studies": 0, "pending": 0})
        a["n_studies"] += 1
        a["pending"] += r["status"] != "reviewed"
        a["last_study_at"] = r["created_at"]
        a["last_level"] = json.loads(r["result_json"]).get("summary", {}).get("level", "")
    for p in pts:
        p.update({"n_studies": 0, "pending": 0, "last_study_at": "", "last_level": ""}, **agg.get(p["code"], {}))
    pts.sort(key=lambda p: p["last_study_at"] or p["created_at"], reverse=True)
    return pts


@app.get("/api/patients")
def patients(request: Request):
    u = require_user(request)
    return {"patients": patients_list(u["id"])}


@app.post("/api/patients")
async def create_patient(request: Request):
    u = require_user(request)
    d = await body(request)
    code = clean(d.get("code"), 60)
    if not code:
        raise ApiError(422, "Укажите код пациента")
    data = patient_payload(d)
    with db() as con:
        if con.execute("SELECT 1 FROM patients WHERE user_id=? AND code=?", (u["id"], code)).fetchone():
            raise ApiError(409, "Пациент с таким кодом уже есть")
        cols = ["user_id", "code", "created_at", *data]
        con.execute(f"INSERT INTO patients ({','.join(cols)}) VALUES ({','.join('?' * len(cols))})",
                    (u["id"], code, now_iso(), *data.values()))
    return {"patient": next(p for p in patients_list(u["id"]) if p["code"] == code)}


def own_patient(request: Request, pid: int):
    u = require_user(request)
    with db() as con:
        r = con.execute("SELECT * FROM patients WHERE id=? AND user_id=?", (pid, u["id"])).fetchone()
    if r is None:
        raise ApiError(404, "Пациент не найден")
    return u, r


@app.patch("/api/patients/{pid}")
async def update_patient(request: Request, pid: int):
    u, r = own_patient(request, pid)
    d = await body(request)
    data = patient_payload(d)
    new_code = clean(d.get("code"), 60) if "code" in d else r["code"]
    if not new_code:
        raise ApiError(422, "Код пациента не может быть пустым")
    with db() as con:
        if new_code != r["code"]:
            if con.execute("SELECT 1 FROM patients WHERE user_id=? AND code=?", (u["id"], new_code)).fetchone():
                raise ApiError(409, "Пациент с таким кодом уже есть")
            con.execute("UPDATE studies SET patient_label=? WHERE user_id=? AND patient_label=?",
                        (new_code, u["id"], r["code"]))
            data["code"] = new_code
        if data:
            con.execute(f"UPDATE patients SET {', '.join(f'{k}=?' for k in data)} WHERE id=?", (*data.values(), pid))
    return {"patient": next(p for p in patients_list(u["id"]) if p["id"] == pid)}


@app.delete("/api/patients/{pid}")
def delete_patient(request: Request, pid: int):
    u, r = own_patient(request, pid)
    with db() as con:
        ids = [x["id"] for x in con.execute("SELECT id FROM studies WHERE user_id=? AND patient_label=?",
                                            (u["id"], r["code"]))]
        con.execute("DELETE FROM studies WHERE user_id=? AND patient_label=?", (u["id"], r["code"]))
        con.execute("DELETE FROM patients WHERE id=?", (pid,))
    for sid in ids:
        shutil.rmtree(FILES / sid, ignore_errors=True)
    return {"status": "ok", "deleted_studies": len(ids)}


@app.delete("/api/studies/{sid}")
def delete_study(request: Request, sid: str):
    row = own_study(request, sid)
    with db() as con:
        con.execute("DELETE FROM studies WHERE id=?", (row["id"],))
    shutil.rmtree(FILES / row["id"], ignore_errors=True)
    return {"status": "ok"}


@app.get("/api/studies/{sid}/images/{slot}")
def study_image(request: Request, sid: str, slot: str):
    row = own_study(request, sid)
    path = FILES / row["id"] / "display.jpg"
    if not path.exists():
        raise ApiError(404, "Снимок не найден")
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=86400"})


@app.get("/api/studies/{sid}/cam/{cls}")
def study_cam(request: Request, sid: str, cls: str):
    row = own_study(request, sid)
    if cls not in CLASS_MAP:
        raise ApiError(404, "Нет такой оценки")
    return FileResponse(cam_file(row["id"], cls), media_type="image/png",
                        headers={"Cache-Control": "private, max-age=86400"})


def cam_file(sid: str, cls: str) -> Path:
    folder = FILES / sid
    path = folder / f"cam_{cls}.png"
    if not path.exists():
        view = cv2.imread(str(folder / "view.png"), cv2.IMREAD_COLOR)
        if view is None:
            raise ApiError(404, "Снимок не найден")
        with gpu_lock:
            t = an.tensor(view)
            cam = an.gradcam(t, an.classes.index(cls), an.fov_mask(view))
        cv2.imwrite(str(path), (np.clip(cam, 0, 1) * 255).astype(np.uint8))  # grey map; the page colours it
    return path


@app.get("/api/trends")
def trends(request: Request, patient_label: str = "", study_type: str = ""):
    u = require_user(request)
    with db() as con:
        rows = con.execute("SELECT * FROM studies WHERE user_id=? AND patient_label=? AND study_type=? "
                           "ORDER BY created_at", (u["id"], patient_label, study_type)).fetchall()
    series: dict[str, list] = {}
    for r in rows:
        for a in json.loads(r["result_json"]).get("analyses", []):
            series.setdefault(a["id"], []).append({"study_id": r["id"], "percentage": a["percentage"],
                                                   "created_at": r["created_at"]})
    return {"series": series}


# ----------------------------------------------------------------------------- printable report
@app.get("/report/{sid}")
def report_page(request: Request, sid: str, print: int = 0):
    import report as R
    u = current_user(request)
    if u is None:
        return Response("<p style='font:16px sans-serif;padding:40px'>Войдите в Iris, чтобы открыть отчёт.</p>",
                        media_type="text/html; charset=utf-8", status_code=401)
    with db() as con:
        row = con.execute("SELECT * FROM studies WHERE id=? AND user_id=?", (sid, u["id"])).fetchone()
    if row is None:
        return Response("<p style='font:16px sans-serif;padding:40px'>Исследование не найдено.</p>",
                        media_type="text/html; charset=utf-8", status_code=404)
    st = study_row(row)
    result = st["result"]
    settings_ = json.loads(u["settings_json"] or "{}")
    doctor_mode = settings_.get("cabinet_mode") == "doctor"
    patient = patient_for(u["id"], row["patient_label"])
    if not doctor_mode:                      # patient mode: the account's own patient card
        patient = {"full_name": u["patient_name"], "birth_date": u["birth_date"]}
    display = cv2.imread(str(FILES / row["id"] / "display.jpg"), cv2.IMREAD_COLOR)
    analyses = result.get("analyses", [])
    top = analyses[0] if analyses else None
    cam, cam_name = None, ""
    if top and top["id"] in ID_TO_CLASS and display is not None:
        try:
            cam = cv2.imread(str(cam_file(row["id"], ID_TO_CLASS[top["id"]])), cv2.IMREAD_GRAYSCALE)
            cam_name = top["name"]
        except ApiError:
            cam = None
    author = {"name": u["display_name"]}
    page = R.build(st, result, patient, display, cam, cam_name, doctor_mode, author, bool(print))
    return Response(page, media_type="text/html; charset=utf-8", headers={"Cache-Control": "no-store"})


# ----------------------------------------------------------------------------- static site
@app.get("/{path:path}")
def site(path: str):
    clean_path = "/" + path.strip("/")
    if clean_path.startswith("/api/"):
        raise ApiError(404, "Нет такого адреса API")
    if clean_path.rstrip("/") in PAGES or clean_path == "/":
        return FileResponse(SITE / "index.html", headers={"Cache-Control": "no-cache"})
    target = (SITE / path).resolve()
    if SITE.resolve() in target.parents and target.is_file():
        return FileResponse(target, headers={"Cache-Control": "no-cache"})
    return FileResponse(SITE / "index.html", headers={"Cache-Control": "no-cache"})


def port_busy(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", port)) == 0


if __name__ == "__main__":
    import uvicorn
    if port_busy(PORT):
        print(f"Port {PORT} is already in use: Iris is probably already running.")
        print(f"Open http://127.0.0.1:{PORT} in the browser, or close the other Iris window first.")
        sys.exit(1)
    if os.environ.get("IRIS_OPEN_BROWSER") == "1":
        import webbrowser
        threading.Timer(4.0, lambda: webbrowser.open(f"http://127.0.0.1:{PORT}/")).start()
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
