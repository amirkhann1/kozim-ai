/* Patients: list, patient form, patient card. */
(() => {
  const { h, link, api } = Iris;

  Iris.loadPatients = async () => (await api('/api/patients')).patients;
  const STUDY_LIMIT = 1000;                      // the server's maximum; its default is only 200

  function nextCode(patients) {
    const nums = patients.map(p => /^P-(\d+)$/i.exec(p.code)).filter(Boolean).map(m => Number(m[1]));
    return `P-${String((nums.length ? Math.max(...nums) : 0) + 1).padStart(4, '0')}`;
  }

  /* ---------- patient form (dialog) ---------- */
  Iris.patientForm = (patient = null, allPatients = []) => new Promise(resolve => {
    const p = patient || {};
    const input = (id, label, attrs) => h('div', { class: 'field' }, h('label', { for: id }, label), h('input', { id, ...attrs }));
    const sex = h('select', { id: 'pf-sex' },
      [['', 'Не указан'], ['m', 'Мужской'], ['f', 'Женский']].map(([v, t]) => h('option', { value: v, selected: (p.sex || '') === v }, t)));
    const diabetes = h('input', { id: 'pf-diabetes', type: 'checkbox', checked: Boolean(p.diabetes) });
    const notes = h('textarea', { id: 'pf-notes', rows: 3, maxlength: 2000 });
    notes.value = p.notes || '';
    const error = h('p', { class: 'form-error', role: 'alert' });
    const save = h('button', { type: 'submit', class: 'btn' }, 'Сохранить');
    let saved = null;
    const form = h('form', { class: 'dialog-body patient-form', novalidate: true },
      h('h2', {}, patient ? 'Пациент' : 'Новый пациент'),
      h('div', { class: 'form-grid' },
        input('pf-code', 'Код пациента', { required: true, maxlength: 60, value: p.code || nextCode(allPatients), autocomplete: 'off' }),
        input('pf-name', 'ФИО', { maxlength: 120, value: p.full_name || '', autocomplete: 'off' }),
        input('pf-birth', 'Дата рождения', { type: 'date', min: '1900-01-01', max: Iris.today(), value: p.birth_date || '' }),
        h('div', { class: 'field' }, h('label', { for: 'pf-sex' }, 'Пол'), sex),
        input('pf-phone', 'Телефон', { type: 'tel', maxlength: 30, value: p.phone || '', autocomplete: 'off' }),
        h('div', { class: 'field field-check' }, h('label', { class: 'check', for: 'pf-diabetes' }, diabetes, 'Диабет'))),
      h('div', { class: 'field' }, h('label', { for: 'pf-notes' }, 'Заметки'), notes),
      error,
      h('div', { class: 'dialog-actions' },
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => dlg.close() }, 'Отмена'), save));
    const dlg = h('dialog', { class: 'dialog dialog-wide', 'aria-label': patient ? 'Пациент' : 'Новый пациент' }, form);
    form.addEventListener('submit', async e => {
      e.preventDefault();
      error.textContent = '';
      const body = {
        code: form.querySelector('#pf-code').value.trim(), full_name: form.querySelector('#pf-name').value,
        birth_date: form.querySelector('#pf-birth').value, sex: sex.value, diabetes: diabetes.checked,
        phone: form.querySelector('#pf-phone').value, notes: notes.value,
      };
      if (!body.code) { error.textContent = 'Укажите код пациента'; return; }
      save.disabled = true;
      try {
        const res = patient
          ? await api(`/api/patients/${p.id}`, { method: 'PATCH', body })
          : await api('/api/patients', { method: 'POST', body });
        saved = res.patient;
        dlg.close();
      } catch (err) {
        error.textContent = err.message;
        save.disabled = false;
      }
    });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(saved); });
    document.body.append(dlg);
    dlg.showModal();
  });

  /* ---------- list ---------- */
  const levelCell = level => h('td', { class: level === 'urgent' ? 'level-urgent' : level === 'attention' ? 'level-attention' : '' },
    Iris.LEVEL[level] || '—');
  const statusBadge = status => status ? h('span', { class: `badge badge-${status}` }, Iris.STATUS[status] || status) : '—';

  async function patientsScreen() {
    const [patients, studies] = await Promise.all([Iris.loadPatients(), api(`/api/studies?limit=${STUDY_LIMIT}`).then(r => r.studies)]);
    const lastStatus = {}, lastPhoto = {};
    for (const st of studies) {
      if (!(st.patient_label in lastStatus)) lastStatus[st.patient_label] = st.status;
      const taken = (st.study_meta?.study_date || st.created_at || '').slice(0, 10);
      if (taken > (lastPhoto[st.patient_label] || '')) lastPhoto[st.patient_label] = taken;
    }
    const state = { query: '', waiting: false };
    const waitingCount = patients.filter(p => p.pending > 0).length;

    const tbody = h('tbody');
    const emptyRow = text => h('tr', { class: 'no-hover' }, h('td', { colspan: 7, class: 'muted' }, text));
    function draw() {
      const q = state.query.trim().toLowerCase();
      const rows = patients.filter(p => (!state.waiting || p.pending > 0)
        && (!q || `${p.code} ${p.full_name}`.toLowerCase().includes(q)));
      tbody.replaceChildren(...(rows.length ? rows.map(p => {
        const href = `/patients/${encodeURIComponent(p.code)}`;
        return h('tr', { onclick: e => { if (!e.target.closest('a')) Iris.go(href); } },
          h('td', {}, link(href, {}, p.code)),
          h('td', {}, p.full_name || '—'),
          h('td', { class: 'num' }, [Iris.ageOf(p.birth_date), Iris.SEX[p.sex]].filter(Boolean).join(', ') || '—'),
          h('td', {}, p.diabetes ? 'Да' : ''),
          h('td', { class: 'num' }, Iris.dateRu(lastPhoto[p.code] || p.last_study_at) || 'нет снимков'),
          h('td', {}, statusBadge(lastStatus[p.code])),
          levelCell(p.last_level));
      }) : [emptyRow(patients.length ? 'Никого не нашлось. Измените поиск или фильтр.'
        : 'Пациентов пока нет. Добавьте первого или загрузите снимок.')]));
    }
    draw();

    const addPatient = async () => {
      const created = await Iris.patientForm(null, patients);
      if (created) Iris.refresh();
    };
    return h('section', { class: 'patients' },
      h('div', { class: 'page-head' },
        h('div', {}, h('h1', {}, 'Пациенты'),
          h('p', {}, waitingCount ? `${waitingCount} ${Iris.plural(waitingCount, ['ждёт', 'ждут', 'ждут'])} проверки`
            : 'Все снимки проверены')),
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: addPatient }, 'Новый пациент'),
          link('/new', { class: 'btn' }, 'Новый снимок'))),
      h('div', { class: 'toolbar' },
        h('div', { class: 'search' },
          h('label', { for: 'pt-search', class: 'visually-hidden' }, 'Поиск по коду или ФИО'),
          h('input', { id: 'pt-search', type: 'search', placeholder: 'Код или ФИО', autocomplete: 'off',
            oninput: e => { state.query = e.target.value; draw(); } })),
        h('label', { class: 'check' },
          h('input', { type: 'checkbox', onchange: e => { state.waiting = e.target.checked; draw(); } }),
          'Только ждущие проверки')),
      h('div', { class: 'panel table-wrap' },
        h('table', { class: 'patients-table' },
          h('thead', {}, h('tr', {}, ['Код', 'ФИО', 'Возраст, пол', 'Диабет', 'Последний снимок', 'Статус', 'Итог модели']
            .map(t => h('th', { scope: 'col' }, t)))),
          tbody)));
  }

  /* ---------- patient card ---------- */
  function sparkline(points, threshold) {
    const W = 160, H = 36, pad = 4;
    const x = i => pad + (points.length === 1 ? (W - 2 * pad) / 2 : i * (W - 2 * pad) / (points.length - 1));
    const y = v => H - pad - (Math.max(0, Math.min(100, v)) / 100) * (H - 2 * pad);
    const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.percentage).toFixed(1)}`).join(' ');
    const above = points.some(p => p.percentage >= threshold * 100);
    return Iris.svg('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img',
      'aria-label': points.map(p => `${Iris.dateRu(p.created_at)}: ${p.percentage}%`).join(', ') },
      Iris.svg('line', { x1: pad, x2: W - pad, y1: y(threshold * 100), y2: y(threshold * 100), class: 'spark-thr' }),
      Iris.svg('path', { d, class: above ? 'spark-line spark-above' : 'spark-line' }),
      points.map((p, i) => Iris.svg('circle', { cx: x(i), cy: y(p.percentage), r: 2.5,
        class: p.percentage >= threshold * 100 ? 'spark-dot spark-above' : 'spark-dot' })));
  }

  async function trendsBlock(code, studies) {
    const groups = {};
    for (const st of studies) (groups[`${st.study_type}|${st.eye_side}`] ||= []).push(st);
    const usable = Object.values(groups).filter(g => g.length >= 2);
    if (!usable.length) return h('p', { class: 'muted' }, 'Динамика появится после второго снимка того же глаза.');
    const byType = {};
    for (const g of usable) byType[g[0].study_type] ||= (await api(
      `/api/trends?patient_label=${encodeURIComponent(code)}&study_type=${encodeURIComponent(g[0].study_type)}`)).series;
    const photoDate = Object.fromEntries(studies.map(st => [st.id, st.study_meta?.study_date || st.created_at]));
    return usable.map(g => {
      const ids = new Set(g.map(st => st.id));
      const latest = g.reduce((a, c) => (photoDate[c.id] > photoDate[a.id] ? c : a));
      const rows = latest.result.analyses.map(a => {
        const pts = (byType[g[0].study_type][a.id] || []).filter(p => ids.has(p.study_id))
          .map(p => ({ ...p, created_at: photoDate[p.study_id] }))
          .sort((x, y) => (x.created_at > y.created_at ? 1 : x.created_at < y.created_at ? -1 : 0));
        const last = pts[pts.length - 1], prev = pts[pts.length - 2];
        const delta = last && prev ? Math.round((last.percentage - prev.percentage) * 10) / 10 : null;
        return h('tr', { class: 'no-hover' },
          h('th', { scope: 'row' }, a.name),
          h('td', {}, sparkline(pts, a.threshold)),
          h('td', { class: 'num' }, last ? `${last.percentage}%` : '—'),
          h('td', { class: 'num muted' }, delta === null ? '' : `${delta > 0 ? '+' : ''}${delta} п.`));
      });
      return h('div', { class: 'trend-group' },
        h('h3', {}, `${latest.study_name}, ${Iris.EYE_PHRASE[latest.eye_side] || latest.eye_side} · ${g.length} ${Iris.plural(g.length, ['снимок', 'снимка', 'снимков'])}`),
        h('div', { class: 'table-wrap' }, h('table', { class: 'trend-table' },
          h('thead', {}, h('tr', {}, ['Находка', 'Оценка по снимкам', 'Последняя', 'Изменение'].map(t => h('th', { scope: 'col' }, t)))),
          h('tbody', {}, rows))));
    });
  }

  async function cardScreen({ code }) {
    const [patients, all] = await Promise.all([Iris.loadPatients(), api(`/api/studies?limit=${STUDY_LIMIT}`).then(r => r.studies)]);
    const p = patients.find(x => x.code === code);
    if (!p) return Iris.notFound('Пациент не найден', `Пациента с кодом ${code} нет в вашем списке.`);
    const studies = all.filter(st => st.patient_label === p.code)
      .sort((a, b) => ((b.study_meta?.study_date || b.created_at) > (a.study_meta?.study_date || a.created_at) ? 1 : -1));

    const edit = async () => {
      const saved = await Iris.patientForm(p, patients);
      if (saved) Iris.go(`/patients/${encodeURIComponent(saved.code)}`, { replace: true });
    };
    const remove = async () => {
      const n = p.n_studies;
      const ok = await Iris.confirmDialog(
        `Удалить пациента ${p.code} и ${n} ${Iris.plural(n, ['исследование', 'исследования', 'исследований'])}? Это нельзя отменить.`,
        { ok: 'Удалить', danger: true });
      if (!ok) return;
      try {
        await api(`/api/patients/${p.id}`, { method: 'DELETE' });
        Iris.toast(`Пациент ${p.code} удалён`);
        Iris.go('/patients', { replace: true });
      } catch (e) { Iris.toast(e.message); }
    };

    const detail = (label, value) => value ? [h('dt', {}, label), h('dd', {}, value)] : null;
    const newHref = `/new?patient=${encodeURIComponent(p.code)}`;
    const studyRows = studies.map(st => {
      const href = `/studies/${encodeURIComponent(st.id)}`;
      const level = st.result?.summary?.level;
      return h('tr', { onclick: e => { if (!e.target.closest('a')) Iris.go(href); } },
        h('td', { class: 'num' }, link(href, {}, Iris.dateRu(st.study_meta?.study_date || st.created_at))),
        h('td', {}, Iris.EYE[st.eye_side] || st.eye_side),
        h('td', {}, st.study_name),
        h('td', { class: level === 'urgent' ? 'level-urgent' : level === 'attention' ? 'level-attention' : '' }, Iris.LEVEL[level] || '—'),
        h('td', {}, h('span', { class: `badge badge-${st.status}` }, Iris.STATUS[st.status] || st.status)));
    });

    return h('section', { class: 'patient-card' },
      h('p', { class: 'crumbs' }, link('/patients', {}, '← Пациенты')),
      h('div', { class: 'page-head' },
        h('div', {}, h('h1', {}, p.full_name || p.code),
          h('p', {}, [p.code, Iris.ageOf(p.birth_date), Iris.SEX[p.sex]].filter(Boolean).join(' · '))),
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: edit }, 'Изменить'),
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: remove, 'aria-label': 'Удалить пациента' }, 'Удалить'),
          link(newHref, { class: 'btn' }, 'Новый снимок'))),
      h('div', { class: 'card-grid' },
        h('div', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Данные пациента')),
          h('dl', { class: 'panel-body patient-details' },
            detail('Код', p.code), detail('ФИО', p.full_name),
            detail('Дата рождения', p.birth_date ? `${Iris.dateRu(p.birth_date)} (${Iris.ageOf(p.birth_date)})` : ''),
            detail('Пол', Iris.SEX[p.sex]), detail('Диабет', p.diabetes ? 'Да' : 'Нет'),
            detail('Телефон', p.phone), detail('Заметки', p.notes))),
        h('div', { class: 'panel' },
          h('div', { class: 'panel-head' }, h('h2', {}, 'Исследования'),
            h('span', { class: 'muted' }, `${studies.length} ${Iris.plural(studies.length, ['снимок', 'снимка', 'снимков'])}`)),
          p.n_studies > studies.length ? h('p', { class: 'notice panel-notice' },
            `Показаны ${studies.length} из ${p.n_studies} снимков: остальные за пределами последних ${STUDY_LIMIT} исследований.`) : null,
          studies.length
            ? h('div', { class: 'table-wrap' }, h('table', { class: 'studies-table' },
              h('thead', {}, h('tr', {}, ['Дата снимка', 'Глаз', 'Тип', 'Итог модели', 'Статус'].map(t => h('th', { scope: 'col' }, t)))),
              h('tbody', {}, studyRows)))
            : h('p', { class: 'panel-body muted' }, 'Снимков пока нет. ', link(newHref, {}, 'Загрузить первый')))),
      h('div', { class: 'panel trends' },
        h('div', { class: 'panel-head' }, h('h2', {}, 'Динамика оценок модели'),
          h('span', { class: 'muted' }, 'Оценка модели, не диагноз. Сравнивайте снимки одного глаза с одного прибора.')),
        h('div', { class: 'panel-body' }, await trendsBlock(p.code, studies))));
  }

  Iris.route('/patients', patientsScreen);
  Iris.route('/patients/:code', cardScreen);
})();
