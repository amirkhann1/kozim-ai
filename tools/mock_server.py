"""Iris stand-in server for developing and testing the interface without the model.

Serves site_classic/ and answers the same API as iris/classic_server.py (same paths, JSON shapes,
status codes and messages) from in-memory sample data. Not shipped to the PC and never used with
real patients.

    python3 tools/mock_server.py --port 8780 --site site_classic

Test hooks: POST /__test/reset (fresh sample data), POST /__test/expire (end all sessions),
GET /__test/count (how many analyze calls arrived).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import mimetypes
import re
import secrets
import struct
import threading
import uuid
import zlib
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

COOKIE = "iris_session"
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

# model id -> (class key used by /cam, display name, threshold); same ids as classic_server.CLASS_MAP
MODELS = {
    "dr_referable": ("dr_referable", "Направляемая диабетическая ретинопатия", 0.30),
    "diabetic_retinopathy": ("dr", "Диабетическая ретинопатия", 0.35),
    "glaucoma": ("glaucoma", "Глаукома", 0.45),
    "amd": ("amd", "Возрастная макулярная дегенерация", 0.40),
    "myopia": ("myopia_pathologic", "Патологическая миопия", 0.50),
    "drusen": ("drusen", "Друзы", 0.40),
    "rvo": ("vascular_occlusion", "Окклюзия вен сетчатки", 0.35),
    "retinitis": ("retinitis", "Ретинит", 0.30),
}
CLASS_KEYS = {cls for cls, _, _ in MODELS.values()}
STUDY_NAMES = {"fundus_color": "Цветное глазное дно", "fundus_mono": "Монохромное глазное дно"}
URGENT = {"retinitis", "rvo"}
REFER = {"dr_referable", "glaucoma", "amd"}
LOCK = threading.Lock()
STATE: dict = {}


class ApiError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status, self.message = status, message


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def clean(v, limit=200) -> str:
    return str(v or "").strip()[:limit]


def pw_hash(pw: str) -> str:
    return hashlib.sha256(pw.encode()).hexdigest()


# ----------------------------------------------------------------------------- analysis results
def analyses_for(probs: dict, sid: str) -> list[dict]:
    out = []
    for mid, (cls, name, thr) in MODELS.items():
        p = probs.get(mid, 0.03)
        detected = p >= thr
        out.append({"id": mid, "info_key": mid, "source_model": "fundus_multidisease", "name": name,
                    "percentage": round(p * 100, 1), "threshold": thr, "threshold_kind": "trigger",
                    "result": "signs_detected" if detected else "no_signs", "uncertain": abs(p - thr) < 0.05,
                    "heatmap": {"slot": "image", "png": f"/api/studies/{sid}/cam/{cls}"},
                    "_rank": (1 if detected else 0, p / thr)})
    out.sort(key=lambda a: a["_rank"], reverse=True)
    for a in out:
        a.pop("_rank")
    return out


def summary_for(analyses: list[dict]) -> dict:
    found = [a for a in analyses if a["result"] == "signs_detected"]
    keys = {a["id"] for a in found}
    if not found:
        return {"level": "ok", "title": "Признаков заболеваний не найдено",
                "text": "Модель не нашла признаков 8 заболеваний, которые она умеет оценивать.",
                "findings": [], "quality_note": ""}
    if keys & URGENT:
        level, title = "urgent", "Найдены признаки, которые стоит показать врачу как можно скорее"
    elif keys & REFER:
        level, title = "attention", "Найдены признаки, нужна консультация офтальмолога"
    else:
        level, title = "attention", "Найдены признаки, которые стоит обсудить с офтальмологом"
    return {"level": level, "title": title, "text": "Покажите снимок офтальмологу.",
            "findings": [a["name"] for a in found], "quality_note": ""}


def make_result(sid, created, stype, label, eye, sdate, location, probs, score=82, prev=None):
    analyses = analyses_for(probs, sid)
    comparison = None
    if prev is not None:
        before = {a["id"]: a["percentage"] for a in prev["result"]["analyses"]}
        comparison = {"previous_study_id": prev["id"], "previous_created_at": prev["created_at"],
                      "changes": [{"model_id": a["id"], "delta_points": round(a["percentage"] - before[a["id"]], 1)}
                                  for a in analyses if a["id"] in before],
                      "warning": "Сравнивается оценка модели, а не диагноз."}
    return {"status": "ok", "study_name": STUDY_NAMES[stype],
            "study": {"id": sid, "created_at": created, "study_type": stype, "study_name": STUDY_NAMES[stype],
                      "patient_label": label, "eye_side": eye, "image_count": 1},
            "study_meta": {"study_date": sdate, "study_location": location},
            "analyses": analyses,
            "quality": {f"Снимок (качество {score}/100)": {"status": "ok", "warnings": [], "score": score}},
            "comparison": comparison, "summary": summary_for(analyses),
            "model": {"run": "fundus_v7_convnext_tiny_448", "normal_detected": False, "fundus_score": 0.91}}


def add_study(uid, label, eye, created, probs, status="ai", review=None, reviewed_at="", location="Sono8 Clinic"):
    sid = uuid.uuid4().hex[:16]
    prev = next((s for s in sorted(STATE["studies"].values(), key=lambda s: s["created_at"], reverse=True)
                 if s["user_id"] == uid and s["patient_label"] == label and s["eye_side"] == eye), None)
    stype = "fundus_color"
    result = make_result(sid, created, stype, label, eye, created[:10], location, probs, prev=prev)
    STATE["studies"][sid] = {"id": sid, "user_id": uid, "created_at": created, "study_type": stype,
                             "study_name": STUDY_NAMES[stype], "patient_label": label, "eye_side": eye,
                             "result": result, "status": status, "review": review or {}, "reviewed_at": reviewed_at}
    ensure_patient(uid, label, created)
    return sid


def ensure_patient(uid, code, created):
    if not any(p["user_id"] == uid and p["code"] == code for p in STATE["patients"].values()):
        pid = STATE["next_pid"]
        STATE["next_pid"] += 1
        STATE["patients"][pid] = {"id": pid, "user_id": uid, "code": code, "full_name": "", "birth_date": "",
                                  "sex": "", "diabetes": 0, "phone": "", "notes": "", "created_at": created}


def seed():
    STATE.clear()
    STATE.update(users={}, sessions={}, studies={}, patients={}, next_uid=2, next_pid=1, analyze_count=0)
    STATE["users"][1] = {"id": 1, "email": "doctor@example.com", "password_hash": pw_hash("iris-test-pass"),
                         "display_name": "Айгерим Сапарова", "patient_name": "", "iin": "", "phone": "",
                         "birth_date": "", "city": "Астана", "created_at": "2026-10-01T09:00:00+00:00",
                         "settings": {"cabinet_mode": "doctor", "clinic": "Sono8 Clinic", "specialty": "Офтальмолог"}}
    for code, name, birth, sex, diab in (("P-0001", "Ержан Касымов", "1968-03-12", "m", 1),
                                         ("P-0002", "Гульнара Ахметова", "1961-07-30", "f", 0),
                                         ("P-0003", "Данияр Сейтов", "1979-11-02", "m", 0),
                                         ("P-0004", "Мария Ким", "1955-01-18", "f", 0)):
        ensure_patient(1, code, "2026-10-05T09:00:00+00:00")
        p = next(p for p in STATE["patients"].values() if p["code"] == code)
        p.update(full_name=name, birth_date=birth, sex=sex, diabetes=diab)
    signed = {"verdicts": {"dr_referable": "confirmed", "diabetic_retinopathy": "confirmed"},
              "conclusion": "Непролиферативная диабетическая ретинопатия.", "recommendation": "Контроль через 6 месяцев.",
              "reviewer": "Айгерим Сапарова", "clinic": "Sono8 Clinic", "specialty": "Офтальмолог",
              "updated_at": "2026-11-10T11:00:00+00:00"}
    add_study(1, "P-0001", "right", "2026-11-10T10:00:00+00:00",
              {"dr_referable": 0.36, "diabetic_retinopathy": 0.52, "drusen": 0.12}, "reviewed", signed,
              "2026-11-10T11:00:00+00:00")
    add_study(1, "P-0001", "right", "2026-12-18T10:00:00+00:00",
              {"dr_referable": 0.48, "diabetic_retinopathy": 0.71, "drusen": 0.15})
    add_study(1, "P-0002", "left", "2026-12-19T10:00:00+00:00", {"rvo": 0.66, "glaucoma": 0.21})
    add_study(1, "P-0003", "right", "2026-12-17T10:00:00+00:00", {"glaucoma": 0.78, "myopia": 0.22}, "draft",
              {"verdicts": {}, "conclusion": "", "recommendation": "", "reviewer": "Айгерим Сапарова",
               "updated_at": "2026-12-17T11:00:00+00:00"})
    add_study(1, "P-0004", "left", "2026-12-15T10:00:00+00:00", {"amd": 0.10}, "reviewed",
              {"verdicts": {}, "conclusion": "Без патологии.", "recommendation": "", "reviewer": "Айгерим Сапарова",
               "updated_at": "2026-12-15T11:00:00+00:00"}, "2026-12-15T11:00:00+00:00")
    add_study(1, "P-0004", "right", "2026-12-20T09:00:00+00:00", {"amd": 0.42, "drusen": 0.30}, "reviewed",
              {"verdicts": {"amd": "confirmed"}, "conclusion": "Ранние признаки ВМД.", "recommendation": "",
               "reviewer": "Айгерим Сапарова", "updated_at": "2026-12-20T10:00:00+00:00"}, "2026-12-20T10:00:00+00:00")


# ----------------------------------------------------------------------------- response shapes
def public_user(u: dict) -> dict:
    return {"id": u["id"], "email": u["email"], "display_name": u["display_name"], "patient_name": u["patient_name"],
            "iin": u["iin"], "phone": u["phone"], "birth_date": u["birth_date"], "city": u["city"],
            "settings": u["settings"], "mode": u["settings"].get("cabinet_mode", "patient")}


def patient_name(uid, code):
    p = next((p for p in STATE["patients"].values() if p["user_id"] == uid and p["code"] == code), None)
    return p["full_name"] if p else ""


def study_row(s: dict) -> dict:
    return {"id": s["id"], "created_at": s["created_at"], "study_type": s["study_type"], "study_name": s["study_name"],
            "patient_label": s["patient_label"], "eye_side": s["eye_side"], "image_count": 1,
            "study_meta": s["result"]["study_meta"], "result": s["result"], "status": s["status"],
            "reviewed_at": s["reviewed_at"], "review": s["review"],
            "patient_name": patient_name(s["user_id"], s["patient_label"])}


def patients_list(uid) -> list[dict]:
    pts = [dict(p) for p in STATE["patients"].values() if p["user_id"] == uid]
    agg: dict = {}
    for s in sorted((s for s in STATE["studies"].values() if s["user_id"] == uid), key=lambda s: s["created_at"]):
        a = agg.setdefault(s["patient_label"], {"n_studies": 0, "pending": 0})
        a["n_studies"] += 1
        a["pending"] += s["status"] != "reviewed"
        a["last_study_at"] = s["created_at"]
        a["last_level"] = s["result"]["summary"]["level"]
    for p in pts:
        p.update({"n_studies": 0, "pending": 0, "last_study_at": "", "last_level": ""}, **agg.get(p["code"], {}))
    pts.sort(key=lambda p: p["last_study_at"] or p["created_at"], reverse=True)
    return pts


# ----------------------------------------------------------------------------- images
def png(width, height, pixel, channels=3) -> bytes:
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff)
    color = 2 if channels == 3 else 0
    raw = b"".join(b"\x00" + b"".join(pixel(x, y) for x in range(width)) for y in range(height))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, color, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))


def fundus_png() -> bytes:
    def px(x, y):
        d = ((x - 128) ** 2 + (y - 128) ** 2) ** 0.5
        if d > 120:
            return b"\x00\x00\x00"
        if ((x - 170) ** 2 + (y - 120) ** 2) ** 0.5 < 16:
            return b"\xf5\xd6\x8a"
        k = 1 - d / 160
        return bytes((int(200 * k + 40), int(80 * k + 20), int(30 * k + 10)))
    return png(256, 256, px)


def cam_png() -> bytes:
    def px(x, y):
        d = ((x - 170) ** 2 + (y - 120) ** 2) ** 0.5
        return bytes((max(0, int(255 - d * 3)),))
    return png(256, 256, px, channels=1)


IMAGES: dict = {}


# ----------------------------------------------------------------------------- handler
class Handler(BaseHTTPRequestHandler):
    site: Path = Path("site_classic")
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    # helpers
    def send(self, status, body: bytes, ctype, extra=None):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def json(self, obj, status=200, extra=None):
        self.send(status, json.dumps(obj, ensure_ascii=False).encode(), "application/json", extra)

    def body(self) -> dict:
        raw = getattr(self, "_raw", b"")
        if not raw:
            return {}
        try:
            d = json.loads(raw)
            return d if isinstance(d, dict) else {}
        except Exception:
            raise ApiError(400, "Некорректный запрос")

    def user(self):
        tok = ""
        for part in (self.headers.get("Cookie") or "").split(";"):
            k, _, v = part.strip().partition("=")
            if k == COOKIE:
                tok = v
        uid = STATE["sessions"].get(tok)
        return STATE["users"].get(uid) if uid else None

    def need_user(self):
        u = self.user()
        if u is None:
            raise ApiError(401, "Войдите в кабинет, чтобы продолжить")
        return u

    def session(self, u, payload):
        tok = secrets.token_urlsafe(24)
        STATE["sessions"][tok] = u["id"]
        self.json(payload, extra={"Set-Cookie": f"{COOKIE}={tok}; Path=/; HttpOnly; SameSite=Lax"})

    def own_study(self, u, sid):
        s = STATE["studies"].get(sid)
        if s is None or s["user_id"] != u["id"]:
            raise ApiError(404, "Исследование не найдено")
        return s

    def own_patient(self, u, pid):
        p = STATE["patients"].get(pid)
        if p is None or p["user_id"] != u["id"]:
            raise ApiError(404, "Пациент не найден")
        return p

    # dispatch
    def do_GET(self):
        self.handle_any("GET")

    def do_POST(self):
        self.handle_any("POST")

    def do_PATCH(self):
        self.handle_any("PATCH")

    def do_DELETE(self):
        self.handle_any("DELETE")

    def handle_any(self, method):
        # always read the whole body, even when the request is refused early, so the
        # connection stays in step for the next request (keep-alive)
        self._raw = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        url = urlparse(self.path)
        path = unquote(url.path)
        try:
            with LOCK:
                if path.startswith("/__test/"):
                    return self.test_hook(method, path)
                if path.startswith("/api/"):
                    return self.api(method, path, parse_qs(url.query))
                if path.startswith("/report/"):
                    return self.report(path.split("/")[2])
            return self.static(path)
        except ApiError as e:
            self.json({"message": e.message}, e.status)

    def test_hook(self, method, path):
        if path == "/__test/reset":
            seed()
        elif path == "/__test/expire":
            STATE["sessions"].clear()
        elif path == "/__test/count":
            return self.json({"analyze": STATE["analyze_count"]})
        elif path == "/__test/bulk":                    # many newer studies for one patient
            d = self.body()
            for i in range(int(d.get("n") or 0)):
                add_study(1, clean(d.get("code")) or "P-0050", "left", f"2026-12-21T{i // 60:02d}:{i % 60:02d}:00+00:00",
                          {"drusen": 0.2})
        self.json({"status": "ok"})

    def static(self, path):
        target = (self.site / path.lstrip("/")).resolve()
        if self.site.resolve() in target.parents and target.is_file():
            ctype = mimetypes.guess_type(str(target))[0] or "application/octet-stream"
            if target.suffix == ".js":
                ctype = "text/javascript"
            return self.send(200, target.read_bytes(), ctype)
        self.send(200, (self.site / "index.html").read_bytes(), "text/html; charset=utf-8")

    def report(self, sid):
        u = self.user()
        if u is None or sid not in STATE["studies"]:
            return self.send(404, "<p>Исследование не найдено.</p>".encode(), "text/html; charset=utf-8")
        self.send(200, f"<!doctype html><title>Отчёт</title><p>Отчёт {sid}</p>".encode(), "text/html; charset=utf-8")

    def api(self, method, path, q):
        parts = path.strip("/").split("/")[1:]          # after "api"
        route = (method, "/".join(parts))
        if route == ("GET", "status"):
            return self.json({"status": "ok", "diagnostic_models": len(MODELS), "device": "CPU", "device_name": "cpu",
                              "model_run": "fundus_v7_convnext_tiny_448", "storage_mode": "local",
                              "enabled_study_types": ["auto", "fundus_color", "fundus_mono"],
                              "study_types": list(STUDY_NAMES), "pilot_access_required": False})
        if route == ("POST", "register"):
            d = self.body()
            name, email, pw = clean(d.get("display_name"), 80), clean(d.get("email")).lower(), str(d.get("password") or "")
            if not name:
                raise ApiError(422, "Укажите имя")
            if not EMAIL_RE.match(email):
                raise ApiError(422, "Проверьте адрес почты")
            if len(pw) < 10:
                raise ApiError(422, "Пароль должен быть не короче 10 символов")
            if any(u["email"] == email for u in STATE["users"].values()):
                raise ApiError(409, "Аккаунт с этой почтой уже есть. Войдите.")
            uid = STATE["next_uid"]
            STATE["next_uid"] += 1
            u = {"id": uid, "email": email, "password_hash": pw_hash(pw), "display_name": name, "patient_name": "",
                 "iin": "", "phone": "", "birth_date": "", "city": "", "created_at": now_iso(),
                 "settings": {"cabinet_mode": "doctor" if d.get("role") == "doctor" else "patient"}}
            STATE["users"][uid] = u
            return self.session(u, {"status": "ok", "user": public_user(u)})
        if route == ("POST", "login"):
            d = self.body()
            email, pw = clean(d.get("email")).lower(), str(d.get("password") or "")
            u = next((u for u in STATE["users"].values() if u["email"] == email), None)
            if u is None or u["password_hash"] != pw_hash(pw):
                raise ApiError(400, "Неверная почта или пароль")
            return self.session(u, {"status": "ok", "user": public_user(u)})
        if route == ("POST", "logout"):
            return self.json({"status": "ok"}, extra={"Set-Cookie": f"{COOKIE}=; Path=/; Max-Age=0"})
        if route == ("GET", "me"):
            u = self.user()
            return self.json({"user": public_user(u) if u else None})

        u = self.need_user()
        if route == ("POST", "profile"):
            d = self.body()
            name = clean(d.get("display_name"), 80)
            if not name:
                raise ApiError(422, "Имя владельца не может быть пустым")
            u.update(display_name=name, patient_name=clean(d.get("patient_name"), 120),
                     iin=re.sub(r"\D", "", str(d.get("iin") or "")), phone=clean(d.get("phone"), 30),
                     birth_date=clean(d.get("birth_date"), 10), city=clean(d.get("city"), 80))
            return self.json({"user": public_user(u)})
        if route == ("POST", "settings"):
            d = self.body()
            s = u["settings"]
            if "cabinet_mode" in d:
                s["cabinet_mode"] = "doctor" if d["cabinet_mode"] == "doctor" else "patient"
            for k, limit in (("clinic", 120), ("specialty", 80)):
                if k in d:
                    s[k] = clean(d[k], limit)
            return self.json({"user": public_user(u)})
        if route == ("POST", "change-password"):
            d = self.body()
            if u["password_hash"] != pw_hash(str(d.get("current_password") or "")):
                raise ApiError(400, "Текущий пароль указан неверно")
            new = str(d.get("new_password") or "")
            if len(new) < 10:
                raise ApiError(422, "Новый пароль должен быть не короче 10 символов")
            u["password_hash"] = pw_hash(new)
            for tok in [t for t, uid in STATE["sessions"].items() if uid == u["id"]]:
                del STATE["sessions"][tok]
            return self.json({"status": "ok"}, extra={"Set-Cookie": f"{COOKIE}=; Path=/; Max-Age=0"})
        if route == ("POST", "delete-account"):
            d = self.body()
            if clean(d.get("email")).lower() != u["email"]:
                raise ApiError(400, "Почта не совпадает с почтой аккаунта")
            if u["password_hash"] != pw_hash(str(d.get("password") or "")):
                raise ApiError(400, "Пароль указан неверно")
            if clean(d.get("confirmation"), 20).upper() != "УДАЛИТЬ":
                raise ApiError(400, "Введите слово УДАЛИТЬ для подтверждения")
            del STATE["users"][u["id"]]
            for sid in [k for k, s in STATE["studies"].items() if s["user_id"] == u["id"]]:
                del STATE["studies"][sid]
            return self.json({"status": "ok"}, extra={"Set-Cookie": f"{COOKIE}=; Path=/; Max-Age=0"})
        if route == ("POST", "analyze"):
            return self.analyze(u, self.body())
        if route == ("GET", "studies"):
            rows = sorted((s for s in STATE["studies"].values() if s["user_id"] == u["id"]),
                          key=lambda s: s["created_at"], reverse=True)
            limit = int((q.get("limit") or ["200"])[0])          # same default and cap as classic_server
            return self.json({"studies": [study_row(s) for s in rows[:max(1, min(limit, 1000))]]})
        if method == "GET" and len(parts) == 2 and parts[0] == "studies":
            return self.json({"study": study_row(self.own_study(u, parts[1]))})
        if method == "DELETE" and len(parts) == 2 and parts[0] == "studies":
            del STATE["studies"][self.own_study(u, parts[1])["id"]]
            return self.json({"status": "ok"})
        if method == "POST" and len(parts) == 3 and parts[0] == "studies" and parts[2] == "review":
            return self.review(u, self.own_study(u, parts[1]), self.body())
        if method == "GET" and len(parts) == 4 and parts[0] == "studies" and parts[2] == "images":
            self.own_study(u, parts[1])
            img = IMAGES.setdefault("fundus", fundus_png())
            return self.send(200, img, "image/png")
        if method == "GET" and len(parts) == 4 and parts[0] == "studies" and parts[2] == "cam":
            self.own_study(u, parts[1])
            if parts[3] not in CLASS_KEYS:
                raise ApiError(404, "Нет такой оценки")
            img = IMAGES.setdefault("cam", cam_png())
            return self.send(200, img, "image/png")
        if route == ("GET", "trends"):
            label, stype = (q.get("patient_label") or [""])[0], (q.get("study_type") or [""])[0]
            series: dict = {}
            for s in sorted(STATE["studies"].values(), key=lambda s: s["created_at"]):
                if s["user_id"] == u["id"] and s["patient_label"] == label and s["study_type"] == stype:
                    for a in s["result"]["analyses"]:
                        series.setdefault(a["id"], []).append({"study_id": s["id"], "percentage": a["percentage"],
                                                               "created_at": s["created_at"]})
            return self.json({"series": series})
        if route == ("GET", "patients"):
            return self.json({"patients": patients_list(u["id"])})
        if route == ("POST", "patients"):
            d = self.body()
            code = clean(d.get("code"), 60)
            if not code:
                raise ApiError(422, "Укажите код пациента")
            data = self.patient_payload(d)
            if any(p["user_id"] == u["id"] and p["code"] == code for p in STATE["patients"].values()):
                raise ApiError(409, "Пациент с таким кодом уже есть")
            ensure_patient(u["id"], code, now_iso())
            p = next(p for p in STATE["patients"].values() if p["user_id"] == u["id"] and p["code"] == code)
            p.update(data)
            return self.json({"patient": next(x for x in patients_list(u["id"]) if x["code"] == code)})
        if method == "PATCH" and len(parts) == 2 and parts[0] == "patients":
            p = self.own_patient(u, int(parts[1]) if parts[1].isdigit() else -1)
            d = self.body()
            data = self.patient_payload(d)
            new_code = clean(d.get("code"), 60) if "code" in d else p["code"]
            if not new_code:
                raise ApiError(422, "Код пациента не может быть пустым")
            if new_code != p["code"]:
                if any(x["user_id"] == u["id"] and x["code"] == new_code for x in STATE["patients"].values()):
                    raise ApiError(409, "Пациент с таким кодом уже есть")
                for s in STATE["studies"].values():
                    if s["user_id"] == u["id"] and s["patient_label"] == p["code"]:
                        s["patient_label"] = new_code
                data["code"] = new_code
            p.update(data)
            return self.json({"patient": next(x for x in patients_list(u["id"]) if x["id"] == p["id"])})
        if method == "DELETE" and len(parts) == 2 and parts[0] == "patients":
            p = self.own_patient(u, int(parts[1]) if parts[1].isdigit() else -1)
            ids = [k for k, s in STATE["studies"].items() if s["user_id"] == u["id"] and s["patient_label"] == p["code"]]
            for sid in ids:
                del STATE["studies"][sid]
            del STATE["patients"][p["id"]]
            return self.json({"status": "ok", "deleted_studies": len(ids)})
        raise ApiError(404, "Нет такого адреса API")

    @staticmethod
    def patient_payload(d):
        out = {k: clean(d.get(k), limit) for k, limit in
               (("full_name", 120), ("birth_date", 10), ("sex", 10), ("phone", 30), ("notes", 2000)) if k in d}
        if out.get("birth_date") and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", out["birth_date"]):
            raise ApiError(422, "Проверьте дату рождения")
        if "sex" in out and out["sex"] not in ("", "m", "f"):
            out["sex"] = ""
        if "diabetes" in d:
            out["diabetes"] = 1 if d.get("diabetes") else 0
        return out

    def analyze(self, u, d):
        STATE["analyze_count"] += 1
        stype = d.get("study_type") or "auto"
        if stype not in ("auto", "fundus_color", "fundus_mono"):
            return self.json({"status": "study_type_unavailable", "message": "Этот тип исследования пока в разработке."})
        label = clean(d.get("patient_label"), 60)
        if not label:
            raise ApiError(422, "Укажите код наблюдения")
        eye = d.get("eye_side") if d.get("eye_side") in ("left", "right", "both", "unknown") else "unknown"
        sdate = clean(d.get("study_date"), 10)
        if sdate and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", sdate):
            raise ApiError(422, "Проверьте дату исследования")
        item = (d.get("images") or {}).get("image")
        if not item or not str(item.get("data", "")).startswith("data:image/"):
            raise ApiError(422, "Загрузите файл снимка")
        if "not-eye" in str(item.get("filename", "")) and not d.get("force_gate"):
            return self.json({"status": "not_eye_image", "allow_force": True, "fundus_score": 0.12,
                              "message": "Iris анализирует только снимки глазного дна (сетчатки). На этом фото сетчатки "
                                         "не видно. Если вы уверены, что это снимок глазного дна, можно всё равно "
                                         "запустить анализ."})
        probs = [{"glaucoma": 0.64, "myopia": 0.18}, {"diabetic_retinopathy": 0.58, "dr_referable": 0.33},
                 {"amd": 0.12}][STATE["analyze_count"] % 3]
        sid = add_study(u["id"], label, eye, now_iso(), probs, location=clean(d.get("study_location"), 120))
        s = STATE["studies"][sid]
        s["study_type"] = "fundus_mono" if stype == "fundus_mono" else "fundus_color"
        if "not-eye" in str(item.get("filename", "")):     # forced run: what classic_server.summary_for returns
            s["result"]["summary"].update(level="unclear", title="Результат ненадёжен: фото не похоже на снимок глазного дна",
                                          text="Анализ запущен вручную. Оценки ниже нельзя использовать, пока не загружен "
                                               "настоящий снимок сетчатки.")
            s["result"]["quality"] = {"Снимок (качество 41/100)": {"status": "warning", "score": 41, "warnings": [
                "фильтр не узнал в фото снимок глазного дна — анализ запущен вручную"]}}
            s["result"]["model"]["fundus_score"] = 0.12
        s["result"]["study_meta"] = {"study_date": sdate, "study_location": clean(d.get("study_location"), 120)}
        return self.json(s["result"])

    def review(self, u, s, d):
        verdicts = {k: v for k, v in (d.get("verdicts") or {}).items()
                    if k in MODELS and v in ("confirmed", "rejected")}
        final = bool(d.get("final"))
        review = {"verdicts": verdicts, "conclusion": clean(d.get("conclusion"), 3000),
                  "recommendation": clean(d.get("recommendation"), 3000), "reviewer": u["display_name"],
                  "clinic": u["settings"].get("clinic", ""), "specialty": u["settings"].get("specialty", ""),
                  "updated_at": now_iso()}
        if final and not review["conclusion"]:
            raise ApiError(422, "Напишите заключение, прежде чем подписать")
        s.update(review=review, status="reviewed" if final else "draft", reviewed_at=now_iso() if final else "")
        return self.json({"study": study_row(s)})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8780)
    ap.add_argument("--site", default="site_classic")
    args = ap.parse_args()
    Handler.site = Path(args.site)
    seed()
    ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
