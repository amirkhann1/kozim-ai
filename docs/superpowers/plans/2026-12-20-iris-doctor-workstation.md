# Iris doctor workstation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the patient-style interface in `site_classic/` with a doctor workstation (patients, new analysis, study review, settings) on the existing Iris API.

**Architecture:** A single-page app in plain HTML/CSS/JS served by the unchanged `iris/classic_server.py`. Classic `<script>` files share one global `window.Iris`; a small path router renders one screen at a time into `<main>`. Development and tests run against a stand-in server (`tools/mock_server.py`) that speaks the same API with sample data, because the real server needs model weights that only exist on the user's PC.

**Tech Stack:** HTML, CSS, JavaScript (ES2020, no modules, no libraries), Python 3 standard library for the stand-in server, Node's built-in test runner with the pre-installed `playwright` package for browser tests.

**Spec:** `docs/superpowers/specs/2026-12-20-iris-doctor-workstation-design.md`

## Global Constraints

- No build step, no npm packages shipped, no CDN or external requests at runtime: the PC may be offline and `Iris.bat` installs only FastAPI and Uvicorn.
- Scripts are classic `<script defer src="/js/…">` files, not ES modules (Windows can serve `.js` as `text/plain`, which breaks module scripts).
- No change to anything under `iris/`.
- Interface language: Russian. Wording on every result: model output, "не диагноз"; footer notice "Iris — исследовательский прототип, не медицинское изделие".
- Font: IBM Plex Sans 400/500/600, Latin + Cyrillic woff2 files in `site_classic/fonts/`, from npm package `@fontsource/ibm-plex-sans` (copy its `OFL` licence file alongside).
- Colours: accent `#1E6B57`, accent dark `#14493C`, ink `#14201E`, muted text `#5B6664`, lines `#E3E8E6`, page `#F4F6F5`, surface `#FFFFFF`, above-threshold / urgent `#B4410C`, above-threshold fill `#D9661F`, below-threshold fill `#9AA8A4`, highlight row `#FFFAF3`. Corners 6–8 px. No gradients, blur, glow, tracked capitals, decorative illustrations.
- All API values reach the DOM as text (`textContent` or the `h()` builder), never through `innerHTML` with API data.
- Every account is put in doctor mode: after sign-in, if `user.mode !== 'doctor'`, POST `/api/settings` `{cabinet_mode: 'doctor'}`.
- Stand-in seed account: `doctor@example.com` / `iris-test-pass` (server rule: passwords ≥ 10 characters).

## Review Focus

- Patient names or notes containing markup (`<b>`, `<img onerror>`, quotes, `&`) must show literally everywhere (list, card, study header). Test in Task 3.
- Session ends mid-use (server returns 401, e.g. after a password change on another tab): the app goes to `/login` and shows "Сессия закончилась, войдите снова". Test in Task 2.
- The Iris server window is closed (requests fail to connect): a banner "Нет связи с сервером Iris. Запустите Iris.bat." with "Повторить" appears; the screen does not go blank. Test in Task 2.
- A study or patient address that does not exist (deleted, mistyped): a "не найдено" state with a link back to patients, not an empty page. Test in Task 6 (study) and Task 4 (patient).
- Leaving a study with unsaved verdicts or text: an in-page confirm "Есть несохранённые изменения. Уйти без сохранения?" before navigating. Test in Task 7.

---

## File structure

| File | Responsibility |
|---|---|
| `tools/mock_server.py` | Stand-in API + static server for development and tests |
| `tests/ui/helpers.js` | Start/stop stand-in, open browser, sign in, sample image bytes |
| `tests/ui/*.test.js` | Browser tests per screen (`node --test tests/ui/`) |
| `site_classic/index.html` | Shell: sidebar, banner, `<main id="screen">`, script tags |
| `site_classic/app.css` | All styles |
| `site_classic/fonts/` | IBM Plex Sans woff2 + `OFL.txt` |
| `site_classic/js/core.js` | `Iris` namespace: API client, DOM builder, router, formatting, shell, banner, confirm dialog |
| `site_classic/js/auth.js` | `/login`, `/register` |
| `site_classic/js/patients.js` | `/patients`, `/patients/<code>`, patient form, trends chart |
| `site_classic/js/analysis.js` | `/new` |
| `site_classic/js/study.js` | `/studies/<id>`: view, heatmap, review |
| `site_classic/js/settings.js` | `/settings` |
| Delete at the end | `design.css`, `design.js`, `doctor.css`, `doctor.js` |

---

### Task 1: Stand-in server and test harness

**Files:**
- Create: `tools/mock_server.py`
- Create: `tests/ui/helpers.js`
- Test: `tests/ui/mock.test.js`

**Interfaces:**
- Produces: `python3 tools/mock_server.py --port N --site site_classic` serving:
  - Static files from `--site`; any non-file, non-`/api/` path returns `index.html` (same rule as `classic_server.py` `site()`).
  - Every endpoint listed under "API used" in the spec, with the same JSON shapes and error bodies `{"message": …}` and status codes as `iris/classic_server.py` (read it for shapes: `public_user`, `study_row`, `patients_list`, `build_analyses`, `summary_for`, `quality_report`, `comparison_for`, `review_study`, `/api/status`). Session cookie `iris_session`.
  - Seed: one doctor account (Global Constraints), 4 patients `P-0001`…`P-0004` with names, birth dates, sex, one with `diabetes: 1`; 6 studies across them covering statuses `ai`, `draft`, `reviewed`, levels `ok`, `attention`, `urgent`, at least one patient with two studies of the same eye (so `comparison` and trends exist). Use the 8 model ids from `CLASS_MAP`.
  - `POST /api/analyze`: image filename containing `not-eye` returns `{"status":"not_eye_image","allow_force":true,"message":…}` unless `force_gate` is true; otherwise creates a study with deterministic scores and creates the patient if new.
  - `GET /api/studies/{id}/images/image` returns a 512×512 PNG (orange disc on black); `GET /api/studies/{id}/cam/{cls}` returns a 512×512 greyscale PNG with a bright blob. PNGs built with `zlib` + `struct`, no imaging library.
  - `GET /report/{id}` returns a small HTML page containing the study id.
  - Test hooks: `POST /__test/reset` (reseed), `POST /__test/expire` (drop all sessions).
- Produces (`tests/ui/helpers.js`, CommonJS): `startServer() -> Promise<{url, stop()}>` (free port, waits until `/api/status` answers), `openBrowser() -> Promise<{browser, page}>` (viewport 1280×800), `signIn(page, url) -> Promise<void>` (fills `/login` form with the seed account and waits for `/patients`), `pngBytes() -> Buffer` (valid small PNG), `SEED = {email, password}`.

- [ ] **Step 1: Write the failing test** `tests/ui/mock.test.js`

```js
test('stand-in answers status and serves the shell for app paths', async () => {
  const s = await startServer();
  const st = await (await fetch(s.url + '/api/status')).json();
  assert.equal(st.diagnostic_models, 8);
  const html = await (await fetch(s.url + '/patients/P-0001')).text();
  assert.match(html, /<main id="screen"/);
  await s.stop();
});
test('login then studies lists the seed studies', async () => {
  // POST /api/login with SEED, reuse Set-Cookie, GET /api/studies -> 6 studies, each with status and result.analyses of length 8
});
test('analyze rejects not-eye image until forced', async () => {
  // POST /api/analyze {patient_label:'P-0009', images:{image:{filename:'not-eye.png', data:'data:image/png;base64,…'}}}
  // -> status 'not_eye_image'; same with force_gate:true -> status 'ok', study.patient_label 'P-0009'; GET /api/patients includes P-0009
});
```

(The shell test needs a placeholder `site_classic/index.html` containing `<main id="screen">`; Task 2 replaces it. Keep the old index.html contents out of this commit's concern: replace it now with the minimal shell.)

- [ ] **Step 2: Run** `node --test tests/ui/mock.test.js` — Expected: FAIL (server file missing).
- [ ] **Step 3: Implement** `tools/mock_server.py` (`http.server.ThreadingHTTPServer`, in-memory state, `argparse` for `--port`, `--site`) and `tests/ui/helpers.js`.
- [ ] **Step 4: Run** `node --test tests/ui/mock.test.js` — Expected: 3 passing.
- [ ] **Step 5: Commit** `git add tools/mock_server.py tests/ui site_classic/index.html && git commit -m "Add Iris stand-in API server and browser test harness"`

---

### Task 2: App shell, core, sign-in

**Files:**
- Create: `site_classic/index.html` (replace), `site_classic/app.css`, `site_classic/fonts/*`, `site_classic/js/core.js`, `site_classic/js/auth.js`
- Test: `tests/ui/auth.test.js`

**Interfaces:**
- Produces (`core.js`, all on `window.Iris`):
  - `api(path: string, {method?, body?: object}) -> Promise<object>`; sends JSON; on non-2xx throws `ApiError {status: number, message: string}` (message from body, else `"Ошибка сервера (N)"`); on network failure throws `ApiError {status: 0}` and shows the connection banner; on 401 for any path except `/api/me` and `/api/login` sets `Iris.notice = 'Сессия закончилась, войдите снова'` and `go('/login')`.
  - `h(tag: string, attrs?: object, ...children: (Node|string|null|false)[]) -> Element`; strings become text nodes; `attrs.on<Event>` adds listeners; `attrs.class`, `attrs.style` (string), other keys as attributes.
  - `route(pattern: string, render: (params: object, query: URLSearchParams) => Node|Promise<Node>)`; patterns like `/patients/:code`; `go(path: string, {replace?: boolean})`; the router intercepts clicks on `a[data-link]`; unknown paths render a not-found state with a link to `/patients`.
  - `beforeLeave(fn: () => boolean|Promise<boolean>)`: one guard the current screen may set; cleared on every route change.
  - `confirmDialog(text: string, {ok: string, cancel: string, danger?: boolean}) -> Promise<boolean>` (in-page `<dialog>`).
  - `toast(text: string)`.
  - State: `Iris.user` (from `/api/me`), `Iris.status` (from `/api/status`).
  - Format helpers: `ageOf(birth: 'YYYY-MM-DD') -> '58 лет'`, `dateRu(iso) -> '20.12.2026'`, `EYE = {right:'Правый (OD)', left:'Левый (OS)', both:'Оба (OU)', unknown:'Не указан'}`, `STATUS = {ai:'Ждёт проверки', draft:'Черновик', reviewed:'Подписано'}`, `LEVEL = {ok:'Норма', unclear:'Неясно', attention:'Есть находки', urgent:'Срочно'}`, `SEX = {m:'муж.', f:'жен.'}`.
  - Shell: sidebar links Пациенты `/patients`, Новый снимок `/new`, Настройки `/settings`; doctor name and clinic; model status line `"<N> моделей · <CPU|GPU>"`; "Выйти" (POST `/api/logout`, go `/login`). Sidebar hidden on `/login` and `/register`. Below 760 px it becomes a top bar with the same links.
- Routes: `/` → `/patients` when signed in; every route except `/login`, `/register` requires `Iris.user`, else `/login`.
- `auth.js`: `/login` (e-mail, password), `/register` (name, e-mail, password ≥ 10, sends `role: 'doctor'`), server error messages shown under the form; after success apply doctor mode (Global Constraints) then `go('/patients')`.

- [ ] **Step 1: Write failing tests** `tests/ui/auth.test.js`

```js
test('signed out visit to /patients lands on /login', …)            // url ends with /login, heading "Вход"
test('wrong password shows the server message', …)                    // text "Неверная почта или пароль"
test('sign in shows sidebar with doctor name and model status', …)  // sidebar has the seed display_name and "8 моделей"
test('register creates a doctor account', …)                         // after register, GET /api/me via page.evaluate -> user.mode === 'doctor'
test('expired session sends the doctor to login with a notice', …)  // POST /__test/expire, click "Новый снимок" -> /login with "Сессия закончилась"
test('closed server shows the connection banner', …)                 // stop server, click a sidebar link -> banner "Нет связи с сервером Iris", button "Повторить"
test('unknown path shows not found with a link to patients', …)
```

- [ ] **Step 2: Run** `node --test tests/ui/auth.test.js` — Expected: FAIL.
- [ ] **Step 3: Add fonts**: `npm pack @fontsource/ibm-plex-sans` in a temp folder, copy `ibm-plex-sans-{cyrillic,latin}-{400,500,600}-normal.woff2` and the licence to `site_classic/fonts/`, declare six `@font-face` rules with the package's `unicode-range` values.
- [ ] **Step 4: Implement** `index.html`, `app.css` (tokens from Global Constraints, shell, forms, buttons, tables, banner, dialog, toast), `core.js`, `auth.js`.
- [ ] **Step 5: Run** `node --test tests/ui/` — Expected: all passing.
- [ ] **Step 6: Commit** `git add site_classic tests/ui && git commit -m "Workstation shell, router and sign-in"`

---

### Task 3: Patient list and patient form

**Files:**
- Create: `site_classic/js/patients.js`
- Modify: `site_classic/app.css`
- Test: `tests/ui/patients.test.js`

**Interfaces:**
- Consumes: Task 2 `Iris.*`.
- Produces: `Iris.patientForm(patient?: object) -> Promise<object|null>` (in-page dialog; resolves with the saved patient from the API or `null` on cancel; new patients get code pre-filled as next `P-NNNN` from the highest existing number). `Iris.loadPatients() -> Promise<object[]>` (GET `/api/patients`).
- `/patients`: heading "Пациенты" with "<N> ждут проверки" (patients with `pending > 0`); search box (code or name, case-insensitive, filters as you type); toggle "Только ждущие проверки"; buttons "Новый пациент", "Новый снимок" (`/new`). Table columns: Код, ФИО, Возраст / пол, Диабет, Последний снимок, Статус, Итог. "Статус" from the patient's latest study status, "Итог" from `last_level` with `Срочно` in `#B4410C`. Rows are links to `/patients/<code>` (URL-encoded). Empty state "Пациентов пока нет. Добавьте первого или загрузите снимок."

- [ ] **Step 1: Write failing tests**

```js
test('list shows seed patients newest study first with waiting count', …)
test('search by name and by code narrows the table', …)
test('waiting filter keeps only patients with pending studies', …)
test('new patient: code prefilled as next number, saved and listed', …)   // P-0005
test('duplicate code shows the server message', …)                         // "Пациент с таким кодом уже есть"
test('markup in a patient name is shown as text', …)                       // create name '<img src=x onerror=window.__x=1>' -> text visible, window.__x undefined
test('row opens the patient card', …)                                      // url /patients/P-0001
```

- [ ] **Step 2: Run** `node --test tests/ui/patients.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement** the list and `patientForm` (fields: Код, ФИО, Дата рождения, Пол м/ж/не указан, Диабет, Телефон, Заметки → POST `/api/patients` or PATCH `/api/patients/{id}`).
- [ ] **Step 4: Run** `node --test tests/ui/` — Expected: all passing.
- [ ] **Step 5: Commit** `git add -A site_classic tests/ui && git commit -m "Patient list and patient form"`

---

### Task 4: Patient card with studies and trends

**Files:**
- Modify: `site_classic/js/patients.js`, `site_classic/app.css`
- Test: `tests/ui/patient-card.test.js`

**Interfaces:**
- Consumes: `Iris.patientForm`, `Iris.loadPatients`.
- `/patients/:code`: details (ФИО, возраст, пол, диабет, телефон, заметки) with "Изменить" (opens `patientForm`, renaming the code updates the URL with `replace`) and "Удалить" (`confirmDialog` text "Удалить пациента <code> и <N> исследований? Это нельзя отменить.", danger; DELETE then `/patients`). Studies of this patient from GET `/api/studies` filtered by `patient_label`, newest first: дата снимка (`study_meta.study_date` or `created_at`), глаз, итог, статус; rows link to `/studies/<id>`. "Новый снимок" → `/new?patient=<code>`.
- Trends: for each `study_type` among the patient's studies with ≥ 2 studies, GET `/api/trends?patient_label=&study_type=`, draw an SVG line chart (x = study dates, y = 0–100 %, one line per model id present, legend with model names from the latest study's analyses, the chart width from its container). With < 2 studies: "Динамика появится после второго снимка".
- Unknown code: not-found state "Пациент не найден" with link to `/patients`.

- [ ] **Step 1: Write failing tests**

```js
test('card shows details and studies newest first', …)
test('edit renames code and updates the address', …)            // P-0002 -> P-0102, url /patients/P-0102
test('delete asks with study count and removes the patient', …)
test('trends chart drawn for patient with two studies', …)       // svg path count >= 1
test('unknown patient code shows not found', …)
```

- [ ] **Step 2: Run** `node --test tests/ui/patient-card.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement** the card and the chart.
- [ ] **Step 4: Run** `node --test tests/ui/` — Expected: all passing.
- [ ] **Step 5: Commit** `git add -A site_classic tests/ui && git commit -m "Patient card with studies and trends"`

---

### Task 5: New analysis

**Files:**
- Create: `site_classic/js/analysis.js`
- Modify: `site_classic/app.css`
- Test: `tests/ui/analysis.test.js`

**Interfaces:**
- Consumes: `Iris.api`, `Iris.loadPatients`.
- `/new` (`?patient=` pre-selects): Пациент (text input with `<datalist>` of existing codes and names; a new code is accepted), Глаз (radio: Правый, Левый, Оба, Не указан; default Не указан), Дата снимка (default today, local date), Где сделан (default = last value, kept in `localStorage['iris-last-location']`), Тип (radio: Авто / Цветное глазное дно / Монохромное; values `auto`, `fundus_color`, `fundus_mono`), Снимок (drop zone + file input, accepts png/jpeg/webp, preview, max 25 MB checked before sending: "Файл больше 25 МБ").
- "Анализировать": disabled while running and while no file or no patient; shows "Анализ… обычно до 10 секунд"; POST `/api/analyze` with `{study_type, patient_label, eye_side, study_date, study_location, images: {image: {filename, data: <data URL>}}}`. On `status: 'ok'` → `go('/studies/' + study.id)`. On `status: 'not_eye_image'` → show the server `message` and "Всё равно анализировать" (resend with `force_gate: true`) and "Выбрать другой файл". On thrown `ApiError` → message under the button.

- [ ] **Step 1: Write failing tests**

```js
test('analysing a photo opens the new study', …)                  // set file via setInputFiles(pngBytes, name 'eye.png'), patient P-0001 -> url /studies/<id>
test('a new patient code is created by the analysis', …)          // patient P-0042, then /patients lists P-0042
test('not-eye photo can be forced after the warning', …)          // file 'not-eye.png' -> warning text, click "Всё равно анализировать" -> study opens
test('button is disabled while the request runs', …)              // click twice quickly -> stand-in receives one analyze (expose count via GET /__test/count?analyze)
test('?patient= preselects the patient', …)
```

(Add `GET /__test/count` returning `{analyze: N}` to the stand-in in this task.)

- [ ] **Step 2: Run** `node --test tests/ui/analysis.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement** `analysis.js` and the stand-in counter.
- [ ] **Step 4: Run** `node --test tests/ui/` — Expected: all passing.
- [ ] **Step 5: Commit** `git add -A site_classic tools tests/ui && git commit -m "New analysis screen"`

---

### Task 6: Study view and heatmap

**Files:**
- Create: `site_classic/js/study.js`
- Modify: `site_classic/app.css`
- Test: `tests/ui/study.test.js`

**Interfaces:**
- Consumes: GET `/api/studies/{id}` → `study` (`study_row` shape: `result.analyses`, `result.summary`, `result.quality`, `result.comparison`, `result.model`, `study_meta`, `status`, `review`, `reviewed_at`, `patient_name`).
- Produces: `Iris.renderFindings(container, analyses, comparison, verdicts, onVerdict)` used by Task 7 (`verdicts: {[modelId]: 'confirmed'|'rejected'}`, `onVerdict(modelId, value|null)`).
- Layout per spec "Study and review": header (code link to `/patients/<code>`, ФИО, возраст/пол, глаз, дата и место, `study_name`, model run, quality from the single `result.quality` entry: its `score`, and `warnings` joined); summary box (`summary.title`, `summary.text`, `summary.quality_note`; `urgent` styled `#B4410C`); left: image `/api/studies/{id}/images/image` in a square canvas; segmented control "Снимок" / "Карта внимания"; with the map on: `<select>` of findings (default `analyses[0]`), opacity slider 15–100 (default 65). Heatmap: load `/api/studies/{id}/cam/{cls}` where `cls` is the `CLASS_MAP` key for the model id (`diabetic_retinopathy`→`dr`, `myopia`→`myopia_pathologic`, `rvo`→`vascular_occlusion`, others same), colour each grey value v through a fixed ramp (0: transparent, 0.35: `#D7263D` 35 %, 0.7: `#FF8A1F` 75 %, 1: `#FFE45C` 95 %) and draw over the image at the slider opacity.
- Findings rows in server order: name, `percentage` %, `threshold*100` %, bar with threshold mark, "неуверенно" when `uncertain`, "+N / −N п." from `comparison.changes` when present; `result === 'signs_detected'` rows highlighted.
- Not found (404): "Исследование не найдено" with link to `/patients`.

- [ ] **Step 1: Write failing tests**

```js
test('study shows header, summary and 8 findings with detected ones highlighted', …)
test('heatmap toggle draws coloured pixels over the photo', …)   // read canvas pixel at blob centre: red channel > green > blue after toggle
test('changes since previous study are shown', …)                // seed patient with two studies
test('uncertain finding is labelled', …)
test('missing study shows not found', …)
```

- [ ] **Step 2: Run** `node --test tests/ui/study.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement** the view.
- [ ] **Step 4: Run** `node --test tests/ui/` — Expected: all passing.
- [ ] **Step 5: Commit** `git add -A site_classic tests/ui && git commit -m "Study view with heatmap"`

---

### Task 7: Review, signing, PDF, delete

**Files:**
- Modify: `site_classic/js/study.js`, `site_classic/app.css`
- Test: `tests/ui/review.test.js`

**Interfaces:**
- Consumes: `Iris.renderFindings`, `Iris.beforeLeave`, `Iris.confirmDialog`.
- Verdict buttons per spec: "Подтверждаю" (`confirmed`) / "Не согласен" (`rejected`), `aria-pressed`, clicking the pressed one clears it; full size on detected rows, small on the others.
- Fields "Заключение" (required to sign) and "Рекомендация", prefilled from `study.review`.
- "Сохранить черновик": POST review `{verdicts, conclusion, recommendation, final: false}`. "Подписать": enabled only when every detected finding has a verdict and the conclusion is not blank; hint text lists what is missing ("Осталось: решение по 1 находке, заключение"); POST with `final: true`.
- Signed (`status === 'reviewed'`): line "Подписано <dateRu(reviewed_at)> · <review.reviewer>", controls read-only, buttons "Открыть PDF" (opens `/report/<id>?print=1` in a new tab) and "Изменить" (unlocks; next save is a draft, as the server does).
- Unsaved changes guard via `Iris.beforeLeave` with the Review Focus text.
- "…" menu → "Удалить исследование" (`confirmDialog`, danger) → DELETE → `/patients/<code>`.

- [ ] **Step 1: Write failing tests**

```js
test('sign stays disabled until detected findings have verdicts and conclusion is filled', …)
test('draft save keeps verdicts after reload', …)
test('signing locks the review and shows signer and PDF link', …)   // PDF link href ends /report/<id>?print=1
test('edit after signing returns to draft on next save', …)         // GET study -> status 'draft'
test('leaving with unsaved changes asks first', …)                  // type in conclusion, click sidebar "Пациенты" -> dialog; cancel stays; confirm leaves
test('delete study returns to the patient card', …)
```

- [ ] **Step 2: Run** `node --test tests/ui/review.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement** review.
- [ ] **Step 4: Run** `node --test tests/ui/` — Expected: all passing.
- [ ] **Step 5: Commit** `git add -A site_classic tests/ui && git commit -m "Review, signing and PDF link"`

---

### Task 8: Settings

**Files:**
- Create: `site_classic/js/settings.js`
- Test: `tests/ui/settings.test.js`

**Interfaces:**
- `/settings`, three sections:
  - "Врач": Имя (`display_name`, required), Специальность, Клиника. Save = POST `/api/profile` with `display_name` plus the user's current `patient_name`, `iin`, `phone`, `birth_date`, `city` sent back unchanged (the server overwrites fields not sent), then POST `/api/settings` `{clinic, specialty}`; sidebar updates.
  - "Пароль": current, new (≥ 10), repeat (must match, checked in the page). POST `/api/change-password`; on success the server ends the session: show "Пароль изменён. Войдите с новым паролем." on `/login`.
  - "Удаление аккаунта": e-mail, password, the word УДАЛИТЬ; POST `/api/delete-account` `{email, password, confirmation}`; on success go `/register`.

- [ ] **Step 1: Write failing tests**

```js
test('saving name, clinic and specialty updates the sidebar and keeps other profile fields', …)  // stand-in seed user has city 'Астана'; after save GET /api/me city still 'Астана'
test('password change signs out and the new password works', …)
test('mismatched new passwords are caught before sending', …)
test('account deletion needs e-mail, password and УДАЛИТЬ', …)    // wrong word -> server message shown
```

- [ ] **Step 2: Run** `node --test tests/ui/settings.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement** `settings.js`.
- [ ] **Step 4: Run** `node --test tests/ui/` — Expected: all passing.
- [ ] **Step 5: Commit** `git add -A site_classic tests/ui && git commit -m "Settings screen"`

---

### Task 9: Remove the old interface, phone widths, docs

**Files:**
- Delete: `site_classic/design.css`, `site_classic/design.js`, `site_classic/doctor.css`, `site_classic/doctor.js`
- Modify: `README.md` (layout table: `site_classic/` = "Doctor workstation (Russian)"; add `tools/mock_server.py` row and the test command), `.gitignore` if test output needs ignoring
- Test: `tests/ui/layout.test.js`

- [ ] **Step 1: Write failing tests**

```js
test('no screen widens a 390 px phone', …)        // for /patients, /patients/P-0001, /new, /studies/<seed id>, /settings: scrollWidth <= 390
test('old files are gone and nothing references them', …)  // GET /design.js -> index.html fallback (no "KozimCharts"); index.html has no design.css/doctor.js
test('no request leaves 127.0.0.1', …)            // page.on('request') across all screens: every URL starts with the stand-in origin
```

- [ ] **Step 2: Run** `node --test tests/ui/layout.test.js` — Expected: FAIL.
- [ ] **Step 3: Delete the old files, fix any overflow, update README.**
- [ ] **Step 4: Run** `node --test tests/ui/` — Expected: all passing.
- [ ] **Step 5: Screenshot** each screen at 1280×800 and 390×844 (deviceScaleFactor 2) into the scratchpad for the user.
- [ ] **Step 6: Commit** `git add -A site_classic tests/ui README.md && git commit -m "Remove the old interface; phone layout; docs"` and push the branch.
