"""Iris — Kozim AI clinical MVP server (local).

FastAPI app that
  * serves the built Next.js site (site/out) at http://127.0.0.1:8780,
  * runs the v7 fundus model (GPU if available),
  * stores doctors, patients, studies and doctor reviews in a local SQLite DB (iris_data/iris.db).

Nothing leaves this computer. Research prototype / clinical decision support, not a medical device.
Run via "Iris.bat".
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import threading
import time
import uuid
from collections import OrderedDict
from contextlib import asynccontextmanager, contextmanager
from pathlib import Path

import cv2
import numpy as np
from fastapi import Cookie, Depends, FastAPI, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import model as M

ROOT = M.ROOT
DATA = Path(os.environ.get("IRIS_DATA", ROOT / "iris_data"))
SITE = Path(os.environ.get("IRIS_SITE", ROOT / "site" / "out"))
DB_PATH = DATA / "iris.db"
SESSION_DAYS = 30
MAX_UPLOAD = 60 * 1024 * 1024
PORT = int(os.environ.get("IRIS_PORT", "8780"))  # 8765 is used by the older "Iris v7" app

an: M.Analyzer | None = None
gpu_lock = threading.Lock()
DEMO_CACHE: "OrderedDict[str, np.ndarray]" = OrderedDict()


# ----------------------------------------------------------------------------- database
SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  clinic TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  created_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS patients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  birth_year INTEGER,
  sex TEXT NOT NULL DEFAULT '',
  diabetes INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS studies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at REAL NOT NULL,
  eye TEXT NOT NULL DEFAULT '',
  filename TEXT NOT NULL DEFAULT '',
  file_key TEXT NOT NULL,
  model_run TEXT NOT NULL,
  results_json TEXT NOT NULL,
  findings_json TEXT NOT NULL,
  normal INTEGER NOT NULL,
  fov_found INTEGER NOT NULL,
  quality_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ai',
  verdicts_json TEXT NOT NULL DEFAULT '{}',
  conclusion TEXT NOT NULL DEFAULT '',
  recommendation TEXT NOT NULL DEFAULT '',
  reviewed_at REAL
);
CREATE INDEX IF NOT EXISTS idx_patients_user ON patients(user_id);
CREATE INDEX IF NOT EXISTS idx_studies_patient ON studies(patient_id);
CREATE INDEX IF NOT EXISTS idx_studies_user ON studies(user_id, created_at);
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
    (DATA / "images").mkdir(exist_ok=True)
    (DATA / "cams").mkdir(exist_ok=True)
    with db() as con:
        con.executescript(SCHEMA)
        con.execute("PRAGMA journal_mode = WAL")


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


def new_session(resp: Response, user_id: int):
    tok = secrets.token_urlsafe(32)
    with db() as con:
        con.execute("DELETE FROM sessions WHERE expires_at < ?", (time.time(),))
        con.execute("INSERT INTO sessions VALUES (?,?,?)", (token_hash(tok), user_id, time.time() + SESSION_DAYS * 86400))
    resp.set_cookie("iris_session", tok, max_age=SESSION_DAYS * 86400, httponly=True, samesite="lax", path="/")


def current_user(iris_session: str | None = Cookie(default=None)) -> dict:
    if not iris_session:
        raise HTTPException(401, "not_authenticated")
    with db() as con:
        row = con.execute(
            "SELECT u.id, u.email, u.name, u.clinic FROM sessions s JOIN users u ON u.id = s.user_id "
            "WHERE s.token_hash = ? AND s.expires_at > ?", (token_hash(iris_session), time.time())).fetchone()
    if not row:
        raise HTTPException(401, "not_authenticated")
    return dict(row)


class RegisterIn(BaseModel):
    email: str = Field(min_length=3, max_length=200)
    password: str = Field(min_length=8, max_length=200)
    name: str = Field(min_length=1, max_length=200)
    clinic: str = Field(default="", max_length=200)


class LoginIn(BaseModel):
    email: str
    password: str


# ----------------------------------------------------------------------------- helpers
def read_image(raw: bytes) -> np.ndarray:
    if len(raw) > MAX_UPLOAD:
        raise HTTPException(413, "file_too_large")
    img = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        try:
            import io
            from PIL import Image
            img = cv2.cvtColor(np.array(Image.open(io.BytesIO(raw)).convert("RGB")), cv2.COLOR_RGB2BGR)
        except Exception:
            raise HTTPException(415, "unsupported_image")
    return img


def run_analysis(img: np.ndarray) -> dict:
    with gpu_lock:
        t0 = time.time()
        out = M.analyze_image(an, img)
        out["ms"] = int((time.time() - t0) * 1000)
    return out


def study_dict(row: sqlite3.Row, with_patient: sqlite3.Row | None = None) -> dict:
    d = {
        "id": row["id"], "patient_id": row["patient_id"], "created_at": row["created_at"], "eye": row["eye"],
        "filename": row["filename"], "model_run": row["model_run"],
        "results": json.loads(row["results_json"]), "findings": json.loads(row["findings_json"]),
        "normal": bool(row["normal"]), "fov_found": bool(row["fov_found"]),
        "quality": json.loads(row["quality_json"]), "status": row["status"],
        "verdicts": json.loads(row["verdicts_json"]), "conclusion": row["conclusion"],
        "recommendation": row["recommendation"], "reviewed_at": row["reviewed_at"],
        "image_url": f"/api/studies/{row['id']}/image",
    }
    if with_patient is not None:
        d["patient"] = patient_dict(with_patient)
    return d


def patient_dict(row: sqlite3.Row) -> dict:
    return {k: row[k] for k in ("id", "code", "full_name", "birth_year", "sex", "notes", "created_at")} | {
        "diabetes": bool(row["diabetes"])}


def own_patient(con, pid: int, user: dict) -> sqlite3.Row:
    row = con.execute("SELECT * FROM patients WHERE id = ? AND user_id = ?", (pid, user["id"])).fetchone()
    if not row:
        raise HTTPException(404, "patient_not_found")
    return row


def own_study(con, sid: int, user: dict) -> sqlite3.Row:
    row = con.execute("SELECT * FROM studies WHERE id = ? AND user_id = ?", (sid, user["id"])).fetchone()
    if not row:
        raise HTTPException(404, "study_not_found")
    return row


# ----------------------------------------------------------------------------- app
@asynccontextmanager
async def lifespan(app: FastAPI):
    global an
    init_db()
    an = M.Analyzer(M.find_run())
    print(f"Iris ready: model {an.meta['run']} on {an.meta['device']}. Data: {DATA}")
    print(f"Open http://127.0.0.1:{PORT} . Close this window to stop Iris.")
    if os.environ.get("IRIS_OPEN_BROWSER") == "1":
        import webbrowser
        threading.Timer(0.8, lambda: webbrowser.open(f"http://127.0.0.1:{PORT}")).start()
    yield


app = FastAPI(title="Iris", lifespan=lifespan)


@app.get("/api/info")
def info():
    return {"model": an.meta, "classes": [{"key": c, "name": M.NAMES[c], "name_en": M.NAMES_EN[c],
                                            "threshold": an.thr[c]} for c in an.classes]}


# --- auth
@app.post("/api/auth/register")
def register(body: RegisterIn, response: Response):
    email = body.email.strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise HTTPException(422, "invalid_email")
    with db() as con:
        if con.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
            raise HTTPException(409, "email_taken")
        cur = con.execute("INSERT INTO users (email, name, clinic, password_hash, created_at) VALUES (?,?,?,?,?)",
                          (email, body.name.strip(), body.clinic.strip(), hash_password(body.password), time.time()))
        uid = cur.lastrowid
    new_session(response, uid)
    return {"id": uid, "email": email, "name": body.name.strip(), "clinic": body.clinic.strip()}


@app.post("/api/auth/login")
def login(body: LoginIn, response: Response):
    with db() as con:
        row = con.execute("SELECT * FROM users WHERE email = ?", (body.email.strip().lower(),)).fetchone()
    if not row or not check_password(body.password, row["password_hash"]):
        time.sleep(0.4)
        raise HTTPException(401, "wrong_credentials")
    new_session(response, row["id"])
    return {"id": row["id"], "email": row["email"], "name": row["name"], "clinic": row["clinic"]}


@app.post("/api/auth/logout")
def logout(response: Response, iris_session: str | None = Cookie(default=None)):
    if iris_session:
        with db() as con:
            con.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash(iris_session),))
    response.delete_cookie("iris_session", path="/")
    return {"ok": True}


@app.get("/api/auth/me")
def me(user: dict = Depends(current_user)):
    return user


# --- public demo (nothing stored)
@app.post("/api/demo/analyze")
async def demo_analyze(file: UploadFile = File(...)):
    img = read_image(await file.read())
    out = run_analysis(img)
    rid = uuid.uuid4().hex[:12]
    DEMO_CACHE[rid] = out["view"]
    while len(DEMO_CACHE) > 30:
        DEMO_CACHE.popitem(last=False)
    return {"id": rid, "image": M.jpg_data_url(out["view"]), "results": out["results"], "findings": out["findings"],
            "normal": out["normal"], "fov_found": out["fov_found"], "quality": out["quality"], "ms": out["ms"]}


@app.get("/api/demo/cam/{rid}/{cls}")
def demo_cam(rid: str, cls: str):
    if rid not in DEMO_CACHE or cls not in an.classes:
        raise HTTPException(404, "not_found")
    with gpu_lock:
        png = M.cam_png(an, DEMO_CACHE[rid], cls)
    return Response(png, media_type="image/png", headers={"Cache-Control": "no-store"})


# --- patients
class PatientIn(BaseModel):
    code: str = Field(min_length=1, max_length=60)
    full_name: str = Field(default="", max_length=200)
    birth_year: int | None = Field(default=None, ge=1900, le=2100)
    sex: str = Field(default="", pattern=r"^(|M|F)$")
    diabetes: bool = False
    notes: str = Field(default="", max_length=4000)


@app.get("/api/patients")
def list_patients(q: str = "", user: dict = Depends(current_user)):
    like = f"%{q.strip()}%"
    with db() as con:
        rows = con.execute(
            """SELECT p.*, COUNT(s.id) AS n_studies, MAX(s.created_at) AS last_study,
                      SUM(CASE WHEN s.status = 'ai' THEN 1 ELSE 0 END) AS n_pending
               FROM patients p LEFT JOIN studies s ON s.patient_id = p.id
               WHERE p.user_id = ? AND (p.code LIKE ? OR p.full_name LIKE ?)
               GROUP BY p.id ORDER BY COALESCE(MAX(s.created_at), p.created_at) DESC""",
            (user["id"], like, like)).fetchall()
        out = []
        for r in rows:
            last = con.execute("SELECT findings_json, normal, status FROM studies WHERE patient_id = ? "
                               "ORDER BY created_at DESC LIMIT 1", (r["id"],)).fetchone()
            out.append(patient_dict(r) | {"n_studies": r["n_studies"], "last_study": r["last_study"],
                                          "n_pending": r["n_pending"] or 0,
                                          "last_findings": json.loads(last["findings_json"]) if last else [],
                                          "last_normal": bool(last["normal"]) if last else None})
    return out


@app.post("/api/patients")
def create_patient(body: PatientIn, user: dict = Depends(current_user)):
    with db() as con:
        cur = con.execute("INSERT INTO patients (user_id, code, full_name, birth_year, sex, diabetes, notes, created_at)"
                          " VALUES (?,?,?,?,?,?,?,?)", (user["id"], body.code.strip(), body.full_name.strip(),
                                                         body.birth_year, body.sex, int(body.diabetes),
                                                         body.notes.strip(), time.time()))
        row = con.execute("SELECT * FROM patients WHERE id = ?", (cur.lastrowid,)).fetchone()
    return patient_dict(row)


@app.get("/api/patients/{pid}")
def get_patient(pid: int, user: dict = Depends(current_user)):
    with db() as con:
        p = own_patient(con, pid, user)
        studies = con.execute("SELECT * FROM studies WHERE patient_id = ? ORDER BY created_at DESC", (pid,)).fetchall()
    return patient_dict(p) | {"studies": [study_dict(s) for s in studies]}


@app.patch("/api/patients/{pid}")
def update_patient(pid: int, body: PatientIn, user: dict = Depends(current_user)):
    with db() as con:
        own_patient(con, pid, user)
        con.execute("UPDATE patients SET code=?, full_name=?, birth_year=?, sex=?, diabetes=?, notes=? WHERE id=?",
                    (body.code.strip(), body.full_name.strip(), body.birth_year, body.sex, int(body.diabetes),
                     body.notes.strip(), pid))
        row = con.execute("SELECT * FROM patients WHERE id = ?", (pid,)).fetchone()
    return patient_dict(row)


@app.delete("/api/patients/{pid}")
def delete_patient(pid: int, user: dict = Depends(current_user)):
    with db() as con:
        own_patient(con, pid, user)
        keys = [r["file_key"] for r in con.execute("SELECT file_key FROM studies WHERE patient_id = ?", (pid,))]
        con.execute("DELETE FROM patients WHERE id = ?", (pid,))
    for k in keys:
        remove_study_files(k)
    return {"ok": True}


# --- studies
def remove_study_files(key: str):
    for p in [DATA / "images" / f"{key}.jpg", *(DATA / "cams").glob(f"{key}_*.png")]:
        try:
            p.unlink()
        except FileNotFoundError:
            pass


@app.post("/api/patients/{pid}/studies")
async def create_study(pid: int, file: UploadFile = File(...), eye: str = Form(default=""),
                       user: dict = Depends(current_user)):
    if eye not in ("", "OD", "OS"):
        raise HTTPException(422, "invalid_eye")
    with db() as con:
        own_patient(con, pid, user)
    img = read_image(await file.read())
    out = run_analysis(img)
    key = uuid.uuid4().hex
    cv2.imwrite(str(DATA / "images" / f"{key}.jpg"), out["view"], [cv2.IMWRITE_JPEG_QUALITY, 95])
    with db() as con:
        cur = con.execute(
            "INSERT INTO studies (patient_id, user_id, created_at, eye, filename, file_key, model_run, results_json,"
            " findings_json, normal, fov_found, quality_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            (pid, user["id"], time.time(), eye, (file.filename or "")[:200], key, an.meta["run"],
             json.dumps(out["results"]), json.dumps(out["findings"]), int(out["normal"]), int(out["fov_found"]),
             json.dumps(out["quality"])))
        row = con.execute("SELECT * FROM studies WHERE id = ?", (cur.lastrowid,)).fetchone()
    return study_dict(row) | {"ms": out["ms"]}


@app.get("/api/studies")
def recent_studies(limit: int = 20, status: str = "", user: dict = Depends(current_user)):
    q = "SELECT s.*, p.code, p.full_name FROM studies s JOIN patients p ON p.id = s.patient_id WHERE s.user_id = ?"
    args: list = [user["id"]]
    if status in ("ai", "reviewed"):
        q += " AND s.status = ?"
        args.append(status)
    q += " ORDER BY s.created_at DESC LIMIT ?"
    args.append(max(1, min(limit, 200)))
    with db() as con:
        rows = con.execute(q, args).fetchall()
    return [study_dict(r) | {"patient_code": r["code"], "patient_name": r["full_name"]} for r in rows]


@app.get("/api/studies/{sid}")
def get_study(sid: int, user: dict = Depends(current_user)):
    with db() as con:
        s = own_study(con, sid, user)
        p = con.execute("SELECT * FROM patients WHERE id = ?", (s["patient_id"],)).fetchone()
        prev = con.execute("SELECT * FROM studies WHERE patient_id = ? AND id != ? AND created_at < ? "
                           "ORDER BY created_at DESC LIMIT 1", (s["patient_id"], sid, s["created_at"])).fetchone()
    d = study_dict(s, p)
    d["previous"] = study_dict(prev) if prev else None
    return d


class ReviewIn(BaseModel):
    verdicts: dict[str, str] = {}
    conclusion: str = Field(default="", max_length=8000)
    recommendation: str = Field(default="", max_length=4000)
    status: str = Field(default="reviewed", pattern=r"^(ai|reviewed)$")


@app.patch("/api/studies/{sid}")
def review_study(sid: int, body: ReviewIn, user: dict = Depends(current_user)):
    verdicts = {k: v for k, v in body.verdicts.items() if k in an.classes and v in ("confirmed", "rejected")}
    with db() as con:
        own_study(con, sid, user)
        con.execute("UPDATE studies SET verdicts_json=?, conclusion=?, recommendation=?, status=?, reviewed_at=? "
                    "WHERE id=?", (json.dumps(verdicts), body.conclusion.strip(), body.recommendation.strip(),
                                   body.status, time.time() if body.status == "reviewed" else None, sid))
        s = own_study(con, sid, user)
        p = con.execute("SELECT * FROM patients WHERE id = ?", (s["patient_id"],)).fetchone()
    return study_dict(s, p)


@app.delete("/api/studies/{sid}")
def delete_study(sid: int, user: dict = Depends(current_user)):
    with db() as con:
        s = own_study(con, sid, user)
        con.execute("DELETE FROM studies WHERE id = ?", (sid,))
    remove_study_files(s["file_key"])
    return {"ok": True}


@app.get("/api/studies/{sid}/image")
def study_image(sid: int, user: dict = Depends(current_user)):
    with db() as con:
        s = own_study(con, sid, user)
    return FileResponse(DATA / "images" / f"{s['file_key']}.jpg", media_type="image/jpeg",
                        headers={"Cache-Control": "private, max-age=3600"})


@app.get("/api/studies/{sid}/cam/{cls}")
def study_cam(sid: int, cls: str, user: dict = Depends(current_user)):
    if cls not in an.classes:
        raise HTTPException(404, "unknown_class")
    with db() as con:
        s = own_study(con, sid, user)
    path = DATA / "cams" / f"{s['file_key']}_{cls}.png"
    if not path.exists():
        view = cv2.imread(str(DATA / "images" / f"{s['file_key']}.jpg"))
        with gpu_lock:
            path.write_bytes(M.cam_png(an, view, cls))
    return FileResponse(path, media_type="image/png", headers={"Cache-Control": "private, max-age=3600"})


@app.get("/api/stats")
def stats(user: dict = Depends(current_user)):
    with db() as con:
        n_pat = con.execute("SELECT COUNT(*) FROM patients WHERE user_id = ?", (user["id"],)).fetchone()[0]
        rows = con.execute("SELECT findings_json, status, created_at FROM studies WHERE user_id = ?",
                           (user["id"],)).fetchall()
    week = time.time() - 7 * 86400
    return {"patients": n_pat, "studies": len(rows),
            "pending": sum(r["status"] == "ai" for r in rows),
            "with_findings": sum(bool(json.loads(r["findings_json"])) for r in rows),
            "this_week": sum(r["created_at"] >= week for r in rows)}


@app.exception_handler(HTTPException)
async def http_err(request: Request, exc: HTTPException):
    return JSONResponse({"detail": exc.detail}, status_code=exc.status_code)


# --- static site (must be last)
if SITE.exists():
    app.mount("/", StaticFiles(directory=SITE, html=True), name="site")
else:
    @app.get("/")
    def no_site():
        return JSONResponse({"detail": f"site not built: {SITE}"}, status_code=500)


if __name__ == "__main__":
    import uvicorn
    import socket
    with socket.socket() as probe:
        if probe.connect_ex(("127.0.0.1", PORT)) == 0:
            print(f"Port {PORT} is already in use - Iris is probably already running in another window.")
            print(f"Open http://127.0.0.1:{PORT} in your browser, or close the other Iris window and start again.")
            raise SystemExit(1)
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
