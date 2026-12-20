/* Patients: list, patient form, patient card. */
(() => {
  const { h, link, api } = Iris;

  Iris.loadPatients = async () => (await api('/api/patients')).patients;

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
    const [patients, studies] = await Promise.all([Iris.loadPatients(), api('/api/studies').then(r => r.studies)]);
    const lastStatus = {};
    for (const st of studies) if (!(st.patient_label in lastStatus)) lastStatus[st.patient_label] = st.status;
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
          h('td', { class: 'num' }, Iris.dateRu(p.last_study_at) || 'нет снимков'),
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
          h('thead', {}, h('tr', {}, ['Код', 'ФИО', 'Возраст, пол', 'Диабет', 'Последний снимок', 'Статус', 'Итог']
            .map(t => h('th', { scope: 'col' }, t)))),
          tbody)));
  }

  Iris.route('/patients', patientsScreen);
})();
