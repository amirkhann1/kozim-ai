# Iris doctor workstation: interface rebuild

Date: 2026-12-20. Status: waiting for approval.

## Why

Iris is used by the ophthalmologist at Sono8 Clinic during the pilot, not by patients. The current local interface (`site_classic/`) grew as a patient-facing site: a marketing home page, articles, an FAQ, an "about" page and a patient cabinet. The doctor tools (patients, confirm/reject per finding, signature, PDF) were added later in `doctor.js` on top of those pages. The doctor has to dig for the work screens, and the look reads as a generic AI-made landing page.

The goal is a calm clinical workstation: the doctor opens Iris, sees the patients waiting for review, opens a study, checks the photo and the heatmap, confirms or rejects each finding, writes a conclusion, signs and prints the report.

The look and flow were agreed on in the clickable mockup "Iris — рабочее место врача (макет)" (claude.ai artifact `ApPE3WhS66BBqCecK67DV9`). That mockup is the visual reference.

## Goals

- The app opens on the doctor's patient list, with what is waiting for review on top.
- A study screen built around the fundus photo: the photo large, a heatmap toggle, the 8 findings with score against threshold, confirm/reject on the findings above threshold, conclusion, recommendation, sign, PDF.
- Every doctor feature that works today keeps working: patients (add, edit, delete, search, filter "waiting"), new analysis upload, review draft and signing, PDF report, comparison with the previous study of the same eye, model score trends per patient, account settings (name, clinic, specialty, password, delete account), login and registration.
- The look: white and dense, one accent colour (Iris green), amber/red only for findings above threshold, IBM Plex Sans (has Cyrillic), no decorative effects. Readable on a laptop and usable on a tablet.

## Non-goals

- No change to the model, the analysis or the database. The server API stays as it is, except where this doc says so.
- The printable report (`iris/report.py`, `/report/<id>`) keeps its current look in this round.
- Patient mode (a patient using Iris on their own) is not offered in the new interface. The server keeps supporting it; the interface sets every account to doctor mode.
- Articles, FAQ, "О проекте" and the marketing home page leave the app. They belong on the public website. Their text is not deleted from the repository history.
- Kazakh and English interface languages: the interface stays Russian, as today.

## Anti-goals (would count as failure even if it works)

- A doctor's existing patients, studies, drafts or signatures become unreachable or change.
- The interface suggests the AI made a diagnosis. Every result screen keeps the "оценка модели, не диагноз" wording and the "не медицинское изделие" notice.
- `Iris.bat` needs new steps, new libraries or an internet connection to run.

## Constraints

- Served by `iris/classic_server.py` from `site_classic/` on `127.0.0.1:8780`. The server returns `index.html` for any path that is not a file and not `/api/...`, so the interface can use its own paths (`/patients/P-0001`, `/studies/<id>`) with no server change.
- Plain HTML, CSS and JavaScript files with no build step and no external libraries or CDNs: the PC may be offline and `Iris.bat` only installs FastAPI and Uvicorn.
- The font is bundled as files in `site_classic/fonts/` (IBM Plex Sans 400/500/600, Latin and Cyrillic), not loaded from Google Fonts.
- API used (all existing):
  - `GET /api/status`, `POST /api/register`, `/api/login`, `/api/logout`, `GET /api/me`
  - `POST /api/profile`, `POST /api/settings` (`cabinet_mode`, `clinic`, `specialty`), `/api/change-password`, `/api/delete-account`
  - `GET/POST /api/patients`, `PATCH/DELETE /api/patients/{id}`
  - `POST /api/analyze` (study type auto/colour/mono, patient code, eye, date, location, image; `force_gate` when the photo fails the fundus check and the doctor insists)
  - `GET /api/studies`, `GET/DELETE /api/studies/{id}`, `POST /api/studies/{id}/review` (`verdicts` by model id, `conclusion`, `recommendation`, `final`)
  - `GET /api/studies/{id}/images/image`, `GET /api/studies/{id}/cam/{class}` (grey PNG: the page colours it)
  - `GET /api/trends?patient_label=&study_type=`, `GET /report/{id}` (`?print=1`)
- The server only lets a doctor sign with a non-empty conclusion (422 otherwise).

## Approaches considered

1. **Rebuild the interface in place on the current code (chosen).** New `index.html`, `app.css`, `app.js` in `site_classic/`, talking to the existing API. Old `design.css`, `design.js`, `doctor.css`, `doctor.js` are removed once the new screens cover everything. Clean result, no server risk; the cost is rewriting about 2,000 lines of interface code.
2. Restyle the current pages and keep their structure. Cheaper, but the doctor flow would still be spread over the cabinet tabs and the patient-site pages, which is the problem we are fixing.
3. Build the workstation as a second app next to the old one (`site_doctor/`). Safe to roll back, but two interfaces to maintain and `Iris.bat` must choose between them.

## The design

### Screens and paths

| Path | Screen |
|---|---|
| `/` | redirects to `/patients` (or to login when signed out) |
| `/patients` | patient list |
| `/patients/<code>` | patient card: details, studies of this patient, score trends |
| `/new` | new analysis (optionally `?patient=<code>`) |
| `/studies/<id>` | study and review |
| `/settings` | account, clinic and specialty, password, delete account |
| `/login`, `/register` | sign in / create account |

A left sidebar holds: Пациенты, Новый снимок, Настройки, the signed-in doctor's name and clinic, the model status (from `/api/status`: number of models, CPU/GPU) and "Выйти". On narrow screens it becomes a top bar.

### Patient list (`/patients`)

Table: code, full name, age and sex (from birth date), diabetes mark, last study date, status of the last study (Ждёт проверки / Черновик / Подписано), level of the last study (Норма / Неясно / Есть находки / Срочно, "Срочно" in red). Sorted by last study, newest first. Search by code or name; filter "Только ждущие проверки". Buttons: "Новый пациент" (form: code pre-filled as the next P-NNNN, name, birth date, sex, diabetes, phone, notes) and "Новый снимок". Clicking a row opens the patient card.

### Patient card (`/patients/<code>`)

Patient details with Edit and Delete (delete asks for confirmation and says how many studies go with it). The patient's studies, newest first: date, eye, level, status; a row opens the study. Score trends: the existing per-model line chart from `/api/trends`, drawn in plain SVG, one chart per study type with data. Button "Новый снимок этому пациенту".

### New analysis (`/new`)

One form: patient (pick an existing code, or type a new one and the patient is created), eye (Правый / Левый / Оба / Не указан), study date (defaults to today), location (remembers the last one), study type (Авто / Цветное / Монохромное), the image (drop or choose; preview). "Анализировать" shows progress, then opens the study. If the server says the photo does not look like a fundus image, show its message and a "Всё равно анализировать" button that resends with `force_gate`.

### Study and review (`/studies/<id>`)

As in the mockup:

- Header: patient code and name, age and sex, eye, study date and location, model version, image quality (and the server's quality note when there is one), a "Срочно" or level badge from the summary.
- Left: the photo large. Toggle Снимок / Карта внимания; with the map on, a picker for which finding's map (defaults to the highest-ranked), and an opacity slider. The grey CAM PNG is coloured on a canvas with a fixed warm palette.
- Right: the 8 findings in the server's order (detected first). Each row: name, score %, threshold %, a bar with a threshold mark, "неуверенно" when the server marks it uncertain, the change since the previous study of the same eye when there is one. Every finding has the doctor's verdict on the model's call, with the labels the PDF already uses: "Подтверждаю" (`confirmed`) and "Не согласен" (`rejected`). Findings above threshold are highlighted, show the two buttons in full and need a verdict before signing. Findings below threshold show the same two buttons small and optional, so the doctor can mark a sign the model missed with "Не согласен".
- Below: Заключение (required to sign) and Рекомендация, "Сохранить черновик", "Подписать". Signing is enabled once every above-threshold finding has a verdict and the conclusion is filled in. After signing: "Подписано <date> · <doctor>", the fields lock until "Изменить" (which turns it back into a draft, as the server does today), and "Открыть PDF" opens `/report/<id>?print=1`.
- The summary text from the server (level, title, advice) sits under the header, worded as model output.
- Delete study is in a "…" menu with confirmation.

### Settings (`/settings`)

Doctor name, clinic, specialty (`/api/profile` and `/api/settings`), change password, delete account (e-mail, password and the word УДАЛИТЬ, as the server requires). Saving the profile sends the account's other profile fields back unchanged, because the server overwrites any it does not receive. On first sign-in the interface sends `cabinet_mode: doctor` if the account is not in doctor mode yet.

### Look

White surfaces on a very light grey page, 1 px borders, 6–8 px corners, Iris green `#1E6B57` as the only accent, amber/red-orange `#B4410C` only for findings above threshold and "Срочно", IBM Plex Sans, body 15–16 px, tabular numbers in tables and scores. No gradients, blur, glow, animations beyond simple state changes, tracked capital labels or decorative illustrations. Light theme only in this round.

### Code layout

`site_classic/index.html` (shell and templates), `app.css`, `app.js` (router, API client, screens), `fonts/`. Old files `design.css`, `design.js`, `doctor.css`, `doctor.js` are deleted at the end. `favicon.svg` stays. The router uses `history.pushState` and reads the path on load and on `popstate`. All values from the API are inserted as text (`textContent` or an escape helper), never as markup.

### Testing

The real server cannot run in the cloud session (the model weights and two helper modules are only on the PC). A small stand-in server for development (`tools/mock_server.py`, not shipped to the PC) serves `site_classic/` and implements the API above with sample data, including the 422/409 errors and the fundus-check rejection. Browser tests with Playwright cover: sign in, patient list and search, add/edit/delete patient, new analysis (including the forced run), review and signing rules, PDF link, settings. Final check on the PC by the user: run `Iris.bat`, analyse a real photo, sign it, open the PDF.

### Registration

`/register` asks for name, e-mail and password and always sends `role: doctor`. Login is e-mail and password.

## Left to the builder

- Exact spacing, sizes and component markup, following the mockup.
- Wording of empty states and error messages (Russian, plain).
- How the trend chart is drawn, within plain SVG.
