"""Printable A4 study report (HTML). The browser's "Print -> Save as PDF" turns it into a PDF."""
from __future__ import annotations

import base64
import html
from datetime import date, datetime

import cv2
import numpy as np

EYES = {"right": "Правый глаз (OD)", "left": "Левый глаз (OS)", "both": "Оба глаза (OU)", "unknown": "Не указан"}
SEX = {"m": "Мужской", "f": "Женский"}
LEVEL = {"ok": ("ok", "✓"), "unclear": ("unclear", "?"), "attention": ("attention", "!"), "urgent": ("urgent", "!")}
VERDICT = {"confirmed": "Подтверждаю", "rejected": "Не согласен"}
STOPS = np.array([[0, 40, 70, 200], [0.35, 30, 190, 210], [0.55, 90, 210, 110], [0.75, 250, 210, 60], [1, 235, 60, 40]],
                 np.float32)  # same colour scale as the website (value, R, G, B)


def esc(v) -> str:
    return html.escape(str(v or ""))


def data_url(img: np.ndarray, quality: int = 88) -> str:
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, quality])
    return "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode()


def overlay(display_bgr: np.ndarray, cam_gray: np.ndarray, strength: float = 0.7) -> np.ndarray:
    h, w = display_bgr.shape[:2]
    v = cv2.resize(cam_gray, (w, h), interpolation=cv2.INTER_LINEAR).astype(np.float32) / 255.0
    rgb = np.stack([np.interp(v, STOPS[:, 0], STOPS[:, i]) for i in (1, 2, 3)], -1)
    alpha = (np.clip((v - 0.12) / 0.88, 0, 1) ** 0.85 * strength)[..., None]
    out = display_bgr.astype(np.float32) * (1 - alpha) + rgb[..., ::-1] * alpha
    return np.clip(out, 0, 255).astype(np.uint8)


def ru_date(iso: str) -> str:
    if not iso:
        return "—"
    try:
        if len(iso) == 10:
            return datetime.strptime(iso, "%Y-%m-%d").strftime("%d.%m.%Y")
        return datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone().strftime("%d.%m.%Y %H:%M")
    except ValueError:
        return iso


def age_text(birth: str) -> str:
    try:
        b = datetime.strptime(birth, "%Y-%m-%d").date()
    except (TypeError, ValueError):
        return ""
    t = date.today()
    y = t.year - b.year - ((t.month, t.day) < (b.month, b.day))
    word = "лет" if 11 <= y % 100 <= 14 else {1: "год", 2: "года", 3: "года", 4: "года"}.get(y % 10, "лет")
    return f"{y} {word}"


def build(study: dict, result: dict, patient: dict, display_bgr: np.ndarray | None, cam_gray: np.ndarray | None,
          cam_name: str, doctor_mode: bool, author: dict, auto_print: bool) -> str:
    meta = result.get("study_meta", {})
    summary = result.get("summary") or {}
    review = study.get("review") or {}
    verdicts = review.get("verdicts", {})
    reviewed = study.get("status") == "reviewed"
    level_cls, level_icon = LEVEL.get(summary.get("level", ""), ("unclear", "?"))
    quality = next(iter((result.get("quality") or {}).values()), {})

    # patient block
    rows = [("Код пациента", study.get("patient_label")),
            ("ФИО", patient.get("full_name") or "не указано")]
    if patient.get("birth_date"):
        rows.append(("Дата рождения", f"{ru_date(patient['birth_date'])} ({age_text(patient['birth_date'])})"))
    if patient.get("sex"):
        rows.append(("Пол", SEX.get(patient["sex"], "")))
    if patient.get("diabetes"):
        rows.append(("Сахарный диабет", "да"))
    rows += [("Глаз", EYES.get(study.get("eye_side"), "Не указан")),
             ("Дата снимка", ru_date(meta.get("study_date")) if meta.get("study_date") else ru_date(study.get("created_at"))),
             ("Где сделан снимок", meta.get("study_location") or "не указано"),
             ("Тип исследования", study.get("study_name")),
             ("Качество снимка", f"{quality.get('score', '—')}/100" + (" · " + "; ".join(quality.get("warnings", []))
                                                                         if quality.get("warnings") else ""))]
    info = "".join(f"<div><dt>{esc(k)}</dt><dd>{esc(v)}</dd></div>" for k, v in rows)

    # images
    figs = ""
    if display_bgr is not None:
        img = cv2.resize(display_bgr, (720, 720), interpolation=cv2.INTER_AREA)
        figs = f'<figure><img src="{data_url(img)}" alt=""><figcaption>Снимок</figcaption></figure>'
        if cam_gray is not None:
            figs += (f'<figure><img src="{data_url(overlay(img, cam_gray))}" alt=""><figcaption>Карта внимания модели: '
                     f'{esc(cam_name)}</figcaption></figure>')

    # findings table
    trs = []
    for a in result.get("analyses", []):
        thr = round(float(a.get("threshold", 0)) * 100)
        found = a.get("result") == "signs_detected"
        v = verdicts.get(a["id"], "")
        cell = f'<span class="v v-{v}">{VERDICT[v]}</span>' if v else ('<span class="muted">—</span>' if doctor_mode or reviewed else "")
        trs.append(f'<tr class="{"hit" if found else ""}"><td>{esc(a["name"])}</td>'
                   f'<td class="num">{a["percentage"]}%</td><td class="num muted">{thr}%</td>'
                   f'<td>{"<b>признаки</b>" if found else "не найдено"}</td>'
                   + (f"<td>{cell}</td>" if doctor_mode or reviewed else "") + "</tr>")
    doc_col = "<th>Врач</th>" if doctor_mode or reviewed else ""
    table = (f'<table><thead><tr><th>Признак</th><th class="num">Оценка модели</th><th class="num">Порог</th>'
             f'<th>Вывод модели</th>{doc_col}</tr></thead><tbody>{"".join(trs)}</tbody></table>')

    tags = "".join(f"<span>{esc(f)}</span>" for f in summary.get("findings", []))
    verdict_box = (f'<section class="verdict {level_cls}"><i>{level_icon}</i><div><small>Итог AI-анализа</small>'
                   f'<h2>{esc(summary.get("title", "Результат анализа"))}</h2>'
                   + (f'<p class="tags">{tags}</p>' if tags else "")
                   + f'<p>{esc(summary.get("text", ""))}</p>'
                   + (f'<p class="note">{esc(summary["quality_note"])}</p>' if summary.get("quality_note") else "")
                   + "</div></section>")

    # doctor block
    if reviewed or (doctor_mode and (review.get("conclusion") or review.get("recommendation"))):
        who = ", ".join(x for x in (review.get("reviewer"), review.get("specialty"), review.get("clinic")) if x)
        state = (f"Заключение подписано {ru_date(study.get('reviewed_at'))}" if reviewed
                 else "Черновик — заключение ещё не подписано")
        doctor = (f'<section class="doctor"><h3>Заключение врача</h3><p class="state">{esc(state)}</p>'
                  f'<div class="cols"><div><h4>Заключение</h4><div class="txt">{esc(review.get("conclusion")) or "—"}</div></div>'
                  f'<div><h4>Рекомендации</h4><div class="txt">{esc(review.get("recommendation")) or "—"}</div></div></div>'
                  f'<div class="sign"><div><span>Врач</span><b>{esc(who) or "&nbsp;"}</b></div>'
                  f'<div><span>Подпись</span><b class="line"></b></div></div></section>')
    elif doctor_mode:
        doctor = ('<section class="doctor"><h3>Заключение врача</h3><p class="state">Не проверено врачом</p>'
                  '<div class="cols"><div><h4>Заключение</h4><div class="txt blank"></div></div><div><h4>Рекомендации</h4><div class="txt blank"></div></div></div>'
                  f'<div class="sign"><div><span>Врач</span><b>{esc(author.get("name"))}</b></div>'
                  '<div><span>Подпись</span><b class="line"></b></div></div></section>')
    else:
        doctor = ('<section class="doctor muted-box"><p>Этот отчёт создан автоматически и ещё не проверен врачом. '
                  'Покажите его офтальмологу.</p></section>')

    model = result.get("model", {})
    return f"""<!DOCTYPE html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Отчёт Iris · {esc(study.get('patient_label'))} · {esc(ru_date(meta.get('study_date') or study.get('created_at')))}</title>
<style>
  @page {{ size: A4; margin: 11mm 13mm 10mm; }}
  * {{ box-sizing: border-box; }}
  :root {{ --ink:#14231f; --soft:#4b5d57; --muted:#7a8a84; --line:#dde5e1; --green:#1f4a3f; --mint:#e3f1ea;
          --warn:#8a5a00; --warn-bg:#fdf3df; --danger:#a2321f; --danger-bg:#fbe6e1; }}
  body {{ margin:0; background:#eef2f0; color:var(--ink); font:10.5pt/1.45 "Segoe UI", Inter, Arial, sans-serif; }}
  .bar {{ position:sticky; top:0; display:flex; gap:10px; justify-content:center; padding:12px; background:#14231f; z-index:5 }}
  .bar button {{ font:inherit; font-weight:600; padding:9px 18px; border-radius:10px; border:0; cursor:pointer; }}
  .bar .primary {{ background:#bfe8d4; color:#0e2a22; }} .bar .ghost {{ background:transparent; color:#d9e7e1; border:1px solid #47605a; }}
  .bar span {{ color:#a9bdb6; align-self:center; font-size:10pt }}
  .page {{ width:210mm; min-height:297mm; margin:18px auto; padding:13mm; background:#fff; box-shadow:0 8px 30px rgba(20,35,31,.12); }}
  header {{ display:flex; justify-content:space-between; align-items:flex-end; padding-bottom:10px; border-bottom:2px solid var(--green); }}
  .brand {{ display:flex; gap:10px; align-items:center; }}
  .mark {{ width:30px; height:30px; border-radius:50%; background:radial-gradient(circle,#0b2b25 0 22%,#7fd8c0 23% 48%,#1f4a3f 49%); }}
  .brand b {{ font-size:15pt; letter-spacing:-.01em }} .brand small {{ display:block; color:var(--muted); font-size:9pt }}
  header .meta {{ text-align:right; color:var(--soft); font-size:9pt }} header h1 {{ margin:0; font-size:14pt; color:var(--ink) }}
  dl {{ display:grid; grid-template-columns:repeat(4,1fr); gap:5px 14px; margin:10px 0 2px; }}
  dl div {{ min-width:0 }} dt {{ color:var(--muted); font-size:8.5pt }} dd {{ margin:0; font-weight:600; font-size:10pt }}
  .verdict {{ display:flex; gap:12px; margin:10px 0; padding:9px 14px; border-radius:10px; background:#f4f6f5; border:1px solid var(--line) }}
  .verdict i {{ flex:none; width:28px; height:28px; border-radius:50%; display:grid; place-items:center; color:#fff; font-style:normal; font-weight:800; background:var(--muted) }}
  .verdict.ok {{ background:var(--mint); border-color:#cfe6da }} .verdict.ok i {{ background:var(--green) }}
  .verdict.attention {{ background:var(--warn-bg); border-color:#f1dcb0 }} .verdict.attention i {{ background:var(--warn) }}
  .verdict.urgent {{ background:var(--danger-bg); border-color:#f0c4b9 }} .verdict.urgent i {{ background:var(--danger) }}
  .verdict small {{ color:var(--soft); font-size:8.5pt; font-weight:600 }} .verdict h2 {{ margin:0 0 3px; font-size:12.5pt }}
  .verdict p {{ margin:2px 0; color:var(--soft) }} .verdict .note {{ font-size:9pt }}
  .tags span {{ display:inline-block; margin:0 5px 3px 0; padding:1px 8px; border-radius:20px; background:#fff; border:1px solid var(--line); font-size:9pt; font-weight:600; color:var(--ink) }}
  .figs {{ display:flex; gap:12px; margin:6px 0; justify-content:center }} figure {{ flex:0 0 50mm; margin:0 }}
  figure img {{ width:100%; border-radius:8px; display:block; background:#000 }}
  figcaption {{ font-size:8.5pt; color:var(--muted); margin-top:4px }}
  table {{ width:100%; border-collapse:collapse; margin:6px 0 2px; font-size:9pt }}
  th {{ text-align:left; font-size:8pt; color:var(--muted); font-weight:600; border-bottom:1px solid var(--line); padding:3px 6px }}
  td {{ padding:2px 6px; border-bottom:1px solid #eef2f0 }} tr.hit td {{ background:#fbf7ee }}
  .num {{ text-align:right; font-variant-numeric:tabular-nums }} .muted {{ color:var(--muted) }}
  .v {{ font-weight:700 }} .v-confirmed {{ color:var(--green) }} .v-rejected {{ color:var(--danger) }}
  .doctor {{ margin-top:8px; padding:10px 14px; border:1px solid var(--line); border-radius:10px; break-inside:avoid }}
  .doctor h3 {{ margin:0; font-size:11.5pt }} .doctor h4 {{ margin:0 0 2px; font-size:9pt; color:var(--muted); font-weight:600 }}
  .cols {{ display:grid; grid-template-columns:1fr 1fr; gap:14px }}
  .doctor .state {{ margin:2px 0 6px; color:var(--muted); font-size:9pt }}
  .txt {{ white-space:pre-wrap; min-height:1.5em }} .txt.blank {{ min-height:40px; border-bottom:1px dashed var(--line) }}
  .sign {{ display:flex; gap:24px; margin-top:12px }} .sign div {{ flex:1 }} .sign span {{ display:block; font-size:8.5pt; color:var(--muted) }}
  .sign b {{ display:block; min-height:22px; border-bottom:1px solid var(--ink); padding-bottom:2px }}
  .muted-box {{ background:#f6f8f7; color:var(--soft) }} .muted-box p {{ margin:0 }}
  footer {{ margin-top:8px; padding-top:6px; border-top:1px solid var(--line); color:var(--muted); font-size:8pt; line-height:1.45 }}
  @media print {{ body {{ background:#fff }} .bar {{ display:none }} .page {{ margin:0; padding:0; width:auto; min-height:0; box-shadow:none }}
    * {{ -webkit-print-color-adjust:exact; print-color-adjust:exact }} }}
</style></head>
<body>
<div class="bar"><button class="primary" onclick="window.print()">Сохранить PDF / Печать</button><button class="ghost" onclick="window.close()">Закрыть</button>
<span>В окне печати выберите «Сохранить как PDF»</span></div>
<main class="page">
  <header><div class="brand"><span class="mark"></span><div><b>Iris</b><small>Kozim AI · исследовательский прототип</small></div></div>
    <div class="meta"><h1>Отчёт исследования глазного дна</h1>№ {esc(study.get('id', '')[:8].upper())} · создан {esc(ru_date(study.get('created_at')))}</div></header>
  <dl>{info}</dl>
  {verdict_box}
  <div class="figs">{figs}</div>
  {table}
  {doctor}
  <footer>Iris — исследовательский прототип, не медицинское изделие. Результат AI — не диагноз: решение принимает врач после осмотра.
  Процент — оценка модели, а не вероятность болезни. Модель {esc(model.get('run', 'v7'))} · {esc(datetime.now().strftime('%d.%m.%Y %H:%M'))}</footer>
</main>
{'<script>window.addEventListener("load",()=>setTimeout(()=>window.print(),400))</script>' if auto_print else ''}
</body></html>"""
