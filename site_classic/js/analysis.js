/* New analysis: patient, eye, date, place, type, photo -> POST /api/analyze -> open the study. */
(() => {
  const { h, api } = Iris;
  const MAX_BYTES = 25 * 1024 * 1024;
  const LOCATION_KEY = 'iris-last-location';
  const remembered = () => { try { return localStorage.getItem(LOCATION_KEY) || ''; } catch (e) { return ''; } };
  const remember = v => { try { localStorage.setItem(LOCATION_KEY, v); } catch (e) { /* private mode */ } };

  const readDataUrl = file => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('Не удалось прочитать файл'));
    r.readAsDataURL(file);
  });

  function radios(name, legend, options, checked) {
    return h('fieldset', { class: 'field radios' }, h('legend', { class: 'label' }, legend),
      h('div', { class: 'radio-row' }, options.map(([value, label]) => h('label', { class: 'radio' },
        h('input', { type: 'radio', name, value, checked: value === checked }), h('span', {}, label)))));
  }

  async function newScreen(_, query) {
    let patients = [];
    try { patients = await Iris.loadPatients(); } catch (e) { if (e.status === 401) throw e; }
    let file = null, previewUrl = null, running = false;

    const patient = h('input', { id: 'an-patient', list: 'an-patients', required: true, maxlength: 60, autocomplete: 'off',
      placeholder: 'Код, например P-0001', value: query.get('patient') || '' });
    const datalist = h('datalist', { id: 'an-patients' },
      patients.map(p => h('option', { value: p.code, label: p.full_name || p.code })));
    const date = h('input', { id: 'an-date', type: 'date', min: '1950-01-01', max: Iris.today(), value: Iris.today() });
    const place = h('input', { id: 'an-place', maxlength: 120, autocomplete: 'off', placeholder: 'Клиника или город', value: remembered() });
    const fileInput = h('input', { id: 'an-file', type: 'file', accept: 'image/png,image/jpeg,image/webp' });
    const preview = h('img', { class: 'an-preview', alt: 'Выбранный снимок', hidden: true });
    const fileName = h('p', { class: 'muted' }, 'PNG, JPG или WEBP, до 25 МБ');
    const error = h('p', { class: 'form-error', role: 'alert' });
    const progress = h('p', { class: 'muted', role: 'status' });
    const go = h('button', { type: 'submit', class: 'btn', disabled: true }, 'Анализировать');
    const gate = h('div', { class: 'notice gate', hidden: true });

    const form = h('form', { class: 'panel panel-body an-form', novalidate: true });
    const refresh = () => { go.disabled = running || !file || !patient.value.trim(); };
    patient.addEventListener('input', refresh);

    function setFile(f) {
      error.textContent = '';
      gate.hidden = true;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      file = null; previewUrl = null; preview.hidden = true;
      if (f && f.size > MAX_BYTES) { error.textContent = 'Файл больше 25 МБ'; fileInput.value = ''; }
      else if (f && !/^image\/(png|jpeg|webp)$/.test(f.type)) { error.textContent = 'Нужен снимок в PNG, JPG или WEBP'; fileInput.value = ''; }
      else if (f) {
        file = f;
        previewUrl = URL.createObjectURL(f);
        preview.src = previewUrl;
        preview.hidden = false;
      }
      fileName.textContent = file ? `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} МБ` : 'PNG, JPG или WEBP, до 25 МБ';
      refresh();
    }
    fileInput.addEventListener('change', () => setFile(fileInput.files[0] || null));

    const drop = h('div', { class: 'drop' }, preview,
      h('div', {}, h('label', { for: 'an-file', class: 'label' }, 'Файл снимка'), h('p', { class: 'muted' }, 'Перетащите снимок сюда или выберите файл'),
        fileInput, fileName));
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('drop-over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('drop-over'));
    drop.addEventListener('drop', e => {
      e.preventDefault();
      drop.classList.remove('drop-over');
      if (e.dataTransfer.files[0]) setFile(e.dataTransfer.files[0]);
    });

    async function run(force) {
      if (running || !file || !patient.value.trim()) return;
      running = true; refresh();
      error.textContent = ''; gate.hidden = true;
      progress.textContent = 'Анализ… обычно до 10 секунд';
      try {
        const body = {
          study_type: form.querySelector('input[name="an-type"]:checked').value,
          patient_label: patient.value.trim(),
          eye_side: form.querySelector('input[name="an-eye"]:checked').value,
          study_date: date.value, study_location: place.value.trim(),
          images: { image: { filename: file.name, data: await readDataUrl(file) } },
        };
        if (force) body.force_gate = true;
        const res = await api('/api/analyze', { method: 'POST', body });
        if (res.status === 'ok') {
          remember(body.study_location);
          const href = `/studies/${encodeURIComponent(res.study.id)}`;
          running = false;
          if (form.isConnected) Iris.go(href);       // the doctor is still here: open the result
          else Iris.toast(`Анализ готов: ${body.patient_label}. Исследование в карточке пациента.`);
          return;
        }
        progress.textContent = '';
        if (res.status === 'not_eye_image') {
          gate.replaceChildren(h('p', {}, res.message),
            h('div', { class: 'actions' },
              res.allow_force ? h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => run(true) }, 'Всё равно анализировать') : null,
              h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { fileInput.value = ''; setFile(null); fileInput.click(); } },
                'Выбрать другой файл')));
          gate.hidden = false;
        } else {
          error.textContent = res.message || 'Не удалось выполнить анализ';
        }
      } catch (e) {
        progress.textContent = '';
        error.textContent = e.message;
      }
      running = false; refresh();
    }
    form.addEventListener('submit', e => { e.preventDefault(); run(false); });
    Iris.beforeLeave(async () => !running || Iris.confirmDialog(
      'Анализ ещё идёт. Уйти? Результат сохранится в карточке пациента.', { ok: 'Уйти', cancel: 'Остаться' }));

    form.append(
      h('div', { class: 'form-grid' },
        h('div', { class: 'field' }, h('label', { for: 'an-patient' }, 'Пациент'), patient, datalist,
          h('small', { class: 'hint' }, 'Новый код создаст карточку пациента')),
        h('div', { class: 'field' }, h('label', { for: 'an-date' }, 'Дата снимка'), date),
        h('div', { class: 'field' }, h('label', { for: 'an-place' }, 'Где сделан снимок'), place)),
      radios('an-eye', 'Глаз', Object.entries(Iris.EYE), 'unknown'),
      radios('an-type', 'Тип снимка', [['auto', 'Авто'], ['fundus_color', 'Цветное глазное дно'], ['fundus_mono', 'Монохромное глазное дно']], 'auto'),
      drop, gate, error,
      h('div', { class: 'actions an-go' }, go, progress));
    refresh();

    return h('section', { class: 'new-analysis' },
      h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Новый снимок'),
        h('p', {}, 'Снимок глазного дна со смартфона с насадкой Iris или с фундус-камеры. Модель v7 оценит признаки 8 заболеваний.'))),
      form);
  }

  Iris.route('/new', newScreen);
})();
