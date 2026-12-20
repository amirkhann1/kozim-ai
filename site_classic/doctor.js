/* Iris — doctor mode + PDF report. Loaded after the main page script; extends it without rewriting it.
   Doctor mode: patients list and cards, per-finding confirm / disagree, conclusion + recommendation, signing.
   Everyone: "PDF-отчёт" opens a printable A4 report (/report/<id>). */
(() => {
  const doc = {patients: [], filter: 'all', query: '', openId: null, adding: false};
  const isDoctor = () => app.user?.mode === 'doctor';
  const post = (path, body, method = 'POST') => api(path, {method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const STATUS = {ai: ['Ждёт проверки', 'wait'], draft: ['Черновик', 'draft'], reviewed: ['Проверено врачом', 'done']};
  const LEVEL = {ok: 'Норма', unclear: 'Неясно', attention: 'Есть находки', urgent: 'Срочно'};
  const SEX = {m: 'муж.', f: 'жен.'};

  function ageOf(birth) {
    if (!birth) return '';
    const b = new Date(`${birth}T00:00:00`), t = new Date();
    let y = t.getFullYear() - b.getFullYear();
    if (t.getMonth() < b.getMonth() || (t.getMonth() === b.getMonth() && t.getDate() < b.getDate())) y -= 1;
    const w = (y % 100 >= 11 && y % 100 <= 14) ? 'лет' : ({1: 'год', 2: 'года', 3: 'года', 4: 'года'}[y % 10] || 'лет');
    return `${y} ${w}`;
  }
  function nextCode() {
    const nums = doc.patients.map(p => /^P-(\d+)$/i.exec(p.code)).filter(Boolean).map(m => Number(m[1]));
    return `P-${String((nums.length ? Math.max(...nums) : 0) + 1).padStart(4, '0')}`;
  }

  /* ---------- mode: texts and visibility ---------- */
  let applyMode = function () {
    const d = isDoctor();
    document.body.classList.toggle('is-doctor', d);
    const hero = $('.az-hero-cabinet');
    if (hero) {
      $('.eyebrow', hero).textContent = d ? 'Кабинет врача' : 'Личное пространство';
      $('h1', hero).textContent = d ? 'Пациенты и заключения' : 'Ваша история зрения';
      $('.az-hero-copy', hero).textContent = d ? 'Пациенты, AI-анализ снимков, проверка находок и подписанные заключения.' : 'Исследования, результаты и профиль пациента. Всё важное — рядом.';
    }
    const label = $('.cabinet-sidebar .sidebar-label');
    if (label) label.textContent = d ? 'Кабинет врача' : 'Личный кабинет';
    const profileTab = $('[data-cabinet-tab="profile"]');
    if (profileTab) profileTab.lastChild.textContent = d ? 'Профиль врача' : 'Данные пациента';
    const ph = $('#cabinet-profile .panel-heading');
    if (ph) { $('h2', ph).textContent = d ? 'Профиль врача' : 'Данные пациента'; $('p', ph).textContent = d ? 'Эти данные попадают в подпись заключения и в PDF-отчёт.' : 'Данные владельца кабинета и карточка наблюдаемого пациента.'; }
    const gate = $('#cabinet-auth-gate h3');
    if (gate) gate.textContent = 'Войдите в кабинет';
    if (!d && $('#cabinet-patients.active')) switchCabinetTab('overview');
  };

  const _setUser = window.setUser;
  window.setUser = function (user) {
    _setUser(user);
    applyMode();
    if (user) {
      $('#settings-mode') && ($('#settings-mode').value = user.mode || 'patient');
      $('#profile-clinic') && ($('#profile-clinic').value = user.settings?.clinic || '');
      $('#profile-specialty') && ($('#profile-specialty').value = user.settings?.specialty || '');
    }
  };

  /* ---------- data ---------- */
  async function loadPatients() {
    if (!isDoctor()) return;
    try { doc.patients = (await api('/api/patients')).patients; } catch (e) { toast(e.message); }
    renderPatients();
  }
  const _loadHistory = window.loadHistory;
  window.loadHistory = async function () { await _loadHistory(); if (isDoctor()) await loadPatients(); };

  /* ---------- history rows: status badge + patient name ---------- */
  const _studyRow = window.studyRow;
  window.studyRow = function (study, index = 0) {
    let html = _studyRow(study, index);
    if (!isDoctor()) return html;
    const [text, cls] = STATUS[study.status] || STATUS.ai;
    html = html.replace(`<strong>${escapeHtml(study.study_name)}</strong>`, `<strong>${escapeHtml(study.study_name)} <em class="kz-st kz-st-${cls}">${text}</em></strong>`);
    if (study.patient_name) html = html.replace(`${escapeHtml(study.patient_label || 'Без кода')} · `, `${escapeHtml(study.patient_label)} · ${escapeHtml(study.patient_name)} · `);
    return html;
  };

  const _renderHistory = window.renderHistory;
  window.renderHistory = function () {
    _renderHistory();
    const d = isDoctor();
    const pending = app.studies.filter(s => s.status !== 'reviewed').length;
    const metric = $('#overview-types')?.closest('.overview-metric');
    if (metric) {
      metric.querySelector('span:not(.om-icon)').textContent = d ? 'Ждут проверки' : 'Типов исследований';
      $('#overview-types').textContent = d ? pending : new Set(app.studies.map(s => s.study_type)).size;
    }
    const pm = $('#overview-patients')?.closest('.overview-metric');
    if (pm) pm.querySelector('span:not(.om-icon)').textContent = d ? 'Пациентов' : 'Кодов наблюдения';
    if (d) $('#overview-patients').textContent = Math.max(doc.patients.length, Number($('#overview-patients').textContent) || 0);
  };

  /* ---------- report modal: PDF button + doctor review ---------- */
  const _renderReport = window.renderReport;
  window.renderReport = function (data, storedStudy = null) {
    _renderReport(data, storedStudy);
    const study = {...(data.study || {}), ...(storedStudy || {})};
    const sid = study.id;
    const body = $('#report-body');
    const action = $('.form-action', body);
    if (!sid || !action) return;
    const pdf = document.createElement('button');
    pdf.type = 'button'; pdf.className = 'btn btn-soft'; pdf.innerHTML = '<i class="ic" data-icon="report" aria-hidden="true"></i> PDF-отчёт';
    pdf.addEventListener('click', () => window.open(`/report/${encodeURIComponent(sid)}`, '_blank', 'noopener'));
    $('#report-cabinet', action).before(pdf);
    if (isDoctor()) mountReview(body, action, data, study);
  };

  function mountReview(body, action, data, study) {
    const review = study.review || {};
    const state = {verdicts: {...(review.verdicts || {})}};
    // verdict buttons on every finding card (cards follow data.analyses order)
    $$('.result-card', body).forEach((card, i) => {
      const item = data.analyses[i];
      if (!item) return;
      const row = document.createElement('div');
      row.className = 'kz-verdict-row';
      row.innerHTML = `<span>Мнение врача</span><div role="group" aria-label="Мнение врача: ${escapeHtml(item.name)}"><button type="button" data-v="confirmed">Подтверждаю</button><button type="button" data-v="rejected">Не согласен</button></div>`;
      const paint = () => $$('button', row).forEach(b => b.setAttribute('aria-pressed', String(state.verdicts[item.id] === b.dataset.v)));
      $$('button', row).forEach(b => b.addEventListener('click', () => {
        state.verdicts[item.id] = state.verdicts[item.id] === b.dataset.v ? undefined : b.dataset.v;
        if (!state.verdicts[item.id]) delete state.verdicts[item.id];
        paint(); dirty();
      }));
      paint();
      card.appendChild(row);
    });
    const box = document.createElement('section');
    box.className = 'kz-review';
    const signed = study.status === 'reviewed';
    box.innerHTML = `<div class="kz-review-head"><div><h3>Заключение врача</h3><p data-review-state></p></div></div>
      <div class="field"><label for="rv-conclusion">Заключение</label><textarea id="rv-conclusion" rows="4" maxlength="3000" placeholder="Например: признаки непролиферативной ДР умеренной степени OD.">${escapeHtml(review.conclusion || '')}</textarea></div>
      <div class="field"><label for="rv-recommendation">Рекомендации</label><textarea id="rv-recommendation" rows="3" maxlength="3000" placeholder="Например: консультация ретинолога, ОКТ макулы, контроль HbA1c.">${escapeHtml(review.recommendation || '')}</textarea></div>
      <div class="kz-review-actions"><button type="button" class="btn btn-soft" data-save>Сохранить черновик</button><button type="button" class="btn btn-primary" data-sign>${signed ? 'Подписать заново' : 'Подписать заключение'}</button></div>
      <div class="message" data-review-msg></div>`;
    action.before(box);
    const stateEl = $('[data-review-state]', box);
    const setState = (st, rv) => {
      stateEl.textContent = st === 'reviewed' ? `Подписано: ${rv.reviewer || ''}${rv.clinic ? ', ' + rv.clinic : ''} · ${localDate(rv.updated_at || new Date().toISOString())}`
        : st === 'draft' ? 'Черновик сохранён, заключение не подписано' : 'AI-результат ещё не проверен врачом';
      box.dataset.status = st || 'ai';
    };
    setState(study.status, review);
    function dirty() { if (box.dataset.status === 'reviewed') stateEl.textContent = 'Есть изменения — подпишите заново'; }
    $$('textarea', box).forEach(t => t.addEventListener('input', dirty));
    async function save(final) {
      const msg = $('[data-review-msg]', box);
      msg.classList.remove('visible');
      $$('button', box).forEach(b => { b.disabled = true; });
      try {
        const res = await post(`/api/studies/${encodeURIComponent(study.id)}/review`, {verdicts: state.verdicts, conclusion: $('#rv-conclusion').value, recommendation: $('#rv-recommendation').value, final});
        setState(res.study.status, res.study.review);
        $('[data-sign]', box).textContent = res.study.status === 'reviewed' ? 'Подписать заново' : 'Подписать заключение';
        toast(final ? 'Заключение подписано' : 'Черновик сохранён');
        loadHistory();
      } catch (e) { msg.textContent = e.message; msg.classList.add('visible'); }
      finally { $$('button', box).forEach(b => { b.disabled = false; }); }
    }
    $('[data-save]', box).addEventListener('click', () => save(false));
    $('[data-sign]', box).addEventListener('click', () => save(true));
    const hint = $('.hint', action);
    if (hint) hint.textContent = 'Отметьте каждую находку, напишите заключение и подпишите.';
  }

  /* ---------- patients panel ---------- */
  const root = () => $('#patients-root');
  function patientRow(p) {
    const meta = [p.birth_date ? ageOf(p.birth_date) : '', SEX[p.sex] || '', p.diabetes ? 'диабет' : ''].filter(Boolean).join(' · ');
    const last = p.last_study_at ? `последний снимок ${localDate(p.last_study_at).replace(/ в .*/, '')}` : 'снимков пока нет';
    const initials = (p.full_name || p.code).trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
    return `<button type="button" class="kz-patient" data-pid="${p.id}"><span class="kz-avatar">${escapeHtml(initials)}</span>
      <span class="kz-p-main"><strong>${escapeHtml(p.full_name || 'Без ФИО')}</strong><span>${escapeHtml(p.code)}${meta ? ' · ' + escapeHtml(meta) : ''}</span></span>
      <span class="kz-p-side"><span>${p.n_studies} ${p.n_studies % 10 === 1 && p.n_studies % 100 !== 11 ? 'исследование' : [2, 3, 4].includes(p.n_studies % 10) && ![12, 13, 14].includes(p.n_studies % 100) ? 'исследования' : 'исследований'} · ${escapeHtml(last)}</span>
      <span class="kz-p-tags">${p.last_level ? `<em class="kz-lv kz-lv-${p.last_level}">${LEVEL[p.last_level] || ''}</em>` : ''}${p.pending ? `<em class="kz-st kz-st-wait">ждут проверки: ${p.pending}</em>` : ''}</span></span>
      <i class="ic" data-icon="chevron-right" aria-hidden="true"></i></button>`;
  }
  function patientForm(p = {}) {
    return `<div class="profile-grid">
      <div class="field"><label for="pf-code">Код пациента</label><input id="pf-code" maxlength="60" required value="${escapeHtml(p.code || nextCode())}"></div>
      <div class="field"><label for="pf-name">ФИО <small class="kz-opt">необязательно</small></label><input id="pf-name" maxlength="120" value="${escapeHtml(p.full_name || '')}" placeholder="Можно оставить только код"></div>
      <div class="field"><label for="pf-birth">Дата рождения</label><input id="pf-birth" type="date" value="${escapeHtml(p.birth_date || '')}" max="${todayIso()}"></div>
      <div class="field"><label for="pf-sex">Пол</label><select id="pf-sex"><option value="">Не указан</option><option value="m" ${p.sex === 'm' ? 'selected' : ''}>Мужской</option><option value="f" ${p.sex === 'f' ? 'selected' : ''}>Женский</option></select></div>
      <div class="field"><label for="pf-phone">Телефон</label><input id="pf-phone" maxlength="30" value="${escapeHtml(p.phone || '')}" placeholder="+7 ..."></div>
      <div class="field kz-check"><label><input id="pf-diabetes" type="checkbox" ${p.diabetes ? 'checked' : ''}> Сахарный диабет</label></div>
      <div class="field full"><label for="pf-notes">Заметки</label><textarea id="pf-notes" rows="2" maxlength="2000" placeholder="Анамнез, жалобы, лечение">${escapeHtml(p.notes || '')}</textarea></div>
    </div>`;
  }
  const formValues = () => ({code: $('#pf-code').value.trim(), full_name: $('#pf-name').value, birth_date: $('#pf-birth').value, sex: $('#pf-sex').value, phone: $('#pf-phone').value, diabetes: $('#pf-diabetes').checked, notes: $('#pf-notes').value});

  function renderPatients() {
    const r = root();
    if (!r || !isDoctor()) return;
    if (doc.openId && doc.patients.some(p => p.id === doc.openId)) return renderPatientCard(doc.patients.find(p => p.id === doc.openId));
    doc.openId = null;
    const q = doc.query.trim().toLowerCase();
    const list = doc.patients.filter(p => (doc.filter !== 'pending' || p.pending) && (!q || `${p.code} ${p.full_name}`.toLowerCase().includes(q)));
    const pendingTotal = doc.patients.reduce((n, p) => n + (p.pending ? 1 : 0), 0);
    r.innerHTML = `<div class="panel-heading"><div><span class="panel-kicker">Картотека</span><h2>Пациенты</h2><p>Карточки пациентов, их снимки и заключения. Код объединяет снимки одного человека.</p></div><button type="button" class="btn btn-primary" data-add><i class="ic" data-icon="plus" aria-hidden="true"></i> Добавить пациента</button></div>
      ${doc.adding ? `<form class="settings-card kz-add" data-add-form><div class="card-title-row"><span class="card-title-icon"><i class="ic" data-icon="id-card" aria-hidden="true"></i></span><div><h3>Новый пациент</h3><p>ФИО можно не указывать: для обезличивания достаточно кода.</p></div></div>${patientForm()}<div class="form-submit"><button type="button" class="btn btn-ghost" data-cancel>Отмена</button><button class="btn btn-primary" type="submit">Сохранить пациента</button></div><div class="message" data-msg></div></form>` : ''}
      <div class="kz-ptools"><div class="field"><label for="pt-search">Поиск</label><input id="pt-search" type="search" placeholder="Код или ФИО" value="${escapeHtml(doc.query)}"></div>
        <div class="kz-chips" role="group" aria-label="Фильтр"><button type="button" data-f="all" aria-pressed="${doc.filter === 'all'}">Все · ${doc.patients.length}</button><button type="button" data-f="pending" aria-pressed="${doc.filter === 'pending'}">Ждут проверки · ${pendingTotal}</button></div></div>
      <div class="portal-card kz-plist">${list.length ? list.map(patientRow).join('') : `<div class="empty">${doc.patients.length ? 'Никого не нашлось.' : 'Пациентов пока нет. Добавьте пациента или просто сделайте анализ — карточка появится сама по коду.'}</div>`}</div>`;
    $('[data-add]', r).addEventListener('click', () => { doc.adding = !doc.adding; renderPatients(); if (doc.adding) $('#pf-name')?.focus(); });
    $('[data-cancel]', r)?.addEventListener('click', () => { doc.adding = false; renderPatients(); });
    $('[data-add-form]', r)?.addEventListener('submit', async e => {
      e.preventDefault();
      try { const res = await post('/api/patients', formValues()); doc.adding = false; toast('Пациент добавлен'); await loadPatients(); openPatient(res.patient.id); }
      catch (err) { const m = $('[data-msg]', r); m.textContent = err.message; m.classList.add('visible'); }
    });
    const search = $('#pt-search', r);
    search.addEventListener('input', () => { doc.query = search.value; const pos = search.selectionStart; renderPatients(); const s = $('#pt-search'); s.focus(); s.setSelectionRange(pos, pos); });
    $$('[data-f]', r).forEach(b => b.addEventListener('click', () => { doc.filter = b.dataset.f; renderPatients(); }));
    $$('[data-pid]', r).forEach(b => b.addEventListener('click', () => openPatient(Number(b.dataset.pid))));
  }

  function openPatient(id) { doc.openId = id; renderPatients(); root()?.scrollIntoView({block: 'start', behavior: 'smooth'}); }

  function renderPatientCard(p) {
    const r = root();
    const studies = app.studies.filter(s => s.patient_label === p.code);
    const meta = [p.birth_date ? `${shortDate(p.birth_date)} (${ageOf(p.birth_date)})` : '', SEX[p.sex] === 'муж.' ? 'мужской' : SEX[p.sex] === 'жен.' ? 'женский' : '', p.diabetes ? 'сахарный диабет' : ''].filter(Boolean).join(' · ');
    r.innerHTML = `<button type="button" class="kz-back" data-back><i class="ic" data-icon="arrow-right" aria-hidden="true"></i> Все пациенты</button>
      <div class="panel-heading"><div><span class="panel-kicker">${escapeHtml(p.code)}</span><h2>${escapeHtml(p.full_name || 'Без ФИО')}</h2><p>${escapeHtml(meta || 'Данные пациента не заполнены')}</p></div><button type="button" class="btn btn-primary" data-new-analysis><i class="ic" data-icon="upload" aria-hidden="true"></i> Новый анализ</button></div>
      <div class="portal-card"><div class="portal-card-head"><h3>Исследования · ${studies.length}</h3>${studies.length > 1 ? '<button type="button" data-trend>Динамика <i class="ic" data-icon="arrow-right" aria-hidden="true"></i></button>' : ''}</div><div class="study-list">${studies.length ? studies.map((s, i) => studyRow(s, i)).join('') : '<div class="empty">Снимков пока нет. Нажмите «Новый анализ».</div>'}</div></div>
      <form class="settings-card kz-edit" data-edit-form><div class="card-title-row"><span class="card-title-icon"><i class="ic" data-icon="id-card" aria-hidden="true"></i></span><div><h3>Карточка пациента</h3><p>Изменение кода переносит на новый код и все снимки пациента.</p></div></div>${patientForm(p)}<div class="form-submit"><button type="button" class="btn btn-danger" data-delete>Удалить пациента</button><button class="btn btn-primary" type="submit">Сохранить</button></div><div class="message" data-msg></div></form>`;
    $('[data-back]', r).addEventListener('click', () => { doc.openId = null; renderPatients(); });
    $('[data-new-analysis]', r).addEventListener('click', () => startAnalysisFor(p.code));
    $('[data-trend]', r)?.addEventListener('click', () => { switchCabinetTab('trends'); $('#trend-patient').value = p.code; if (studies[0]) $('#trend-type').value = studies[0].study_type; updateTrend(); });
    $$('[data-study-id]', r).forEach(b => b.addEventListener('click', () => openStoredStudy(b.dataset.studyId)));
    $('[data-edit-form]', r).addEventListener('submit', async e => {
      e.preventDefault();
      try { await post(`/api/patients/${p.id}`, formValues(), 'PATCH'); toast('Карточка сохранена'); await loadHistory(); }
      catch (err) { const m = $('[data-msg]', r); m.textContent = err.message; m.classList.add('visible'); }
    });
    $('[data-delete]', r).addEventListener('click', async () => {
      if (!window.confirm(`Удалить пациента ${p.code} и все его снимки (${studies.length})? Это нельзя отменить.`)) return;
      try { await api(`/api/patients/${p.id}`, {method: 'DELETE'}); doc.openId = null; toast('Пациент удалён'); await loadHistory(); }
      catch (err) { toast(err.message); }
    });
  }

  function startAnalysisFor(code) {
    navigate('/analysis');
    $('#patient-label').value = code;
    updateReadiness();
    setTimeout(() => $('#az-types')?.scrollIntoView({block: 'center', behavior: 'smooth'}), 60);
  }

  /* ---------- settings + doctor profile ---------- */
  $('#profile-form')?.addEventListener('submit', () => {
    if (!isDoctor()) return;
    post('/api/settings', {clinic: $('#profile-clinic').value, specialty: $('#profile-specialty').value}).then(res => { app.user = res.user; }).catch(e => toast(e.message));
  });
  const _switch = window.switchCabinetTab;
  window.switchCabinetTab = function (name) { _switch(name); if (name === 'patients') loadPatients(); };

  function topbar() {
    const eb = $('#topbar-eyebrow');
    if (eb && location.pathname.replace(/\/$/, '') === '/cabinet') eb.textContent = isDoctor() ? 'Кабинет врача' : 'Личное пространство';
  }
  document.addEventListener('kozim:route', () => setTimeout(topbar, 0));
  const _apply = applyMode;
  applyMode = function () { _apply(); topbar(); };
  if (app.user) { applyMode(); loadPatients(); }
})();
