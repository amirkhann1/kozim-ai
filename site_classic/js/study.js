/* Study screen: header, model summary, photo with heatmap, findings. Review is added on top of this. */
(() => {
  const { h, link, api } = Iris;
  const fmt = n => Number(n).toLocaleString('ru-RU', { maximumFractionDigits: 1 });
  const CAM_CLASS = { diabetic_retinopathy: 'dr', myopia: 'myopia_pathologic', rvo: 'vascular_occlusion' };

  /* grey CAM value 0..1 -> rgba, warm ramp, transparent at 0 */
  const RAMP = [[0, [215, 38, 61, 0]], [0.35, [215, 38, 61, 0.35]], [0.7, [255, 138, 31, 0.75]], [1, [255, 228, 92, 0.95]]];
  function ramp(v) {
    for (let i = 1; i < RAMP.length; i++) {
      const [p1, c1] = RAMP[i];
      if (v <= p1) {
        const [p0, c0] = RAMP[i - 1], t = (v - p0) / (p1 - p0);
        return c0.map((c, k) => c + (c1[k] - c) * t);
      }
    }
    return RAMP[RAMP.length - 1][1];
  }
  const loadImage = src => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Не удалось загрузить изображение'));
    img.src = src;
  });

  function imageViewer(study) {
    const analyses = study.result.analyses || [];
    const canvas = h('canvas', { width: 512, height: 512, role: 'img', 'aria-label': 'Снимок глазного дна' });
    const ctx = canvas.getContext('2d');
    const state = { heat: false, item: analyses[0], opacity: 0.65 };
    const layers = {};
    let photo = null, token = 0;

    async function heatLayer(item) {
      if (layers[item.id]) return layers[item.id];
      const src = item.heatmap?.png || `/api/studies/${encodeURIComponent(study.id)}/cam/${CAM_CLASS[item.id] || item.id}`;
      const cam = await loadImage(src);
      const off = document.createElement('canvas');
      off.width = cam.naturalWidth; off.height = cam.naturalHeight;
      const octx = off.getContext('2d');
      octx.drawImage(cam, 0, 0);
      const data = octx.getImageData(0, 0, off.width, off.height);
      const px = data.data;
      for (let i = 0; i < px.length; i += 4) {
        const [r, g, b, a] = ramp(px[i] / 255);
        px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = Math.round(a * 255);
      }
      octx.putImageData(data, 0, 0);
      return (layers[item.id] = off);
    }

    async function draw() {
      const mine = ++token;
      if (!photo) return;
      let layer = null;
      if (state.heat && state.item) {
        try { layer = await heatLayer(state.item); } catch (e) { note.textContent = e.message; }
      }
      if (mine !== token) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.globalAlpha = 1;
      ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
      if (layer) {
        ctx.globalAlpha = state.opacity;
        ctx.drawImage(layer, 0, 0, canvas.width, canvas.height);
        ctx.globalAlpha = 1;
      }
      canvas.dataset.ready = layer ? 'heat' : 'image';
    }

    const note = h('p', { class: 'hint' });
    const segImage = h('button', { type: 'button', class: 'seg', 'aria-pressed': 'true' }, 'Снимок');
    const segHeat = h('button', { type: 'button', class: 'seg', 'aria-pressed': 'false', disabled: !analyses.length }, 'Карта внимания');
    const pick = h('select', { id: 'hm-pick' }, analyses.map(a => h('option', { value: a.id }, `${a.name} · ${fmt(a.percentage)}%`)));
    const opacity = h('input', { id: 'hm-opacity', type: 'range', min: 15, max: 100, value: 65 });
    const heatControls = h('div', { class: 'hm-controls', hidden: true },
      h('div', { class: 'field' }, h('label', { for: 'hm-pick' }, 'Карта для'), pick),
      h('div', { class: 'field' }, h('label', { for: 'hm-opacity' }, 'Прозрачность карты'), opacity));
    const setHeat = on => {
      state.heat = on;
      segImage.setAttribute('aria-pressed', String(!on));
      segHeat.setAttribute('aria-pressed', String(on));
      heatControls.hidden = !on;
      note.textContent = on ? 'Карта показывает участки снимка, которые сильнее всего повлияли на оценку модели (Grad-CAM). '
        + 'Это не разметка поражений и не диагноз.' : '';
      draw();
    };
    segImage.addEventListener('click', () => setHeat(false));
    segHeat.addEventListener('click', () => setHeat(true));
    pick.addEventListener('change', () => { state.item = analyses.find(a => a.id === pick.value); draw(); });
    opacity.addEventListener('input', () => { state.opacity = Number(opacity.value) / 100; draw(); });

    loadImage(`/api/studies/${encodeURIComponent(study.id)}/images/image`).then(img => {
      photo = img;
      canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
      draw();
    }).catch(e => { note.textContent = e.message; });

    return h('div', { class: 'study-image' },
      h('div', { class: 'photo' }, canvas),
      h('div', { class: 'hm-bar' }, h('div', { class: 'segmented', role: 'group', 'aria-label': 'Режим просмотра' }, segImage, segHeat)),
      heatControls, note);
  }

  /* findings list; verdict controls are added when onVerdict is given (review) */
  Iris.renderFindings = (container, analyses, comparison, verdicts = {}, onVerdict = null) => {
    const changes = Object.fromEntries((comparison?.changes || []).map(c => [c.model_id, c.delta_points]));
    container.replaceChildren(...analyses.map(a => {
      const detected = a.result === 'signs_detected';
      const thr = a.threshold * 100;
      const delta = changes[a.id];
      const meta = [
        a.uncertain ? 'неуверенно: оценка близко к порогу' : '',
        delta !== undefined && delta !== 0 ? `${delta > 0 ? '+' : '−'}${fmt(Math.abs(delta))} п. с прошлого снимка` : '',
      ].filter(Boolean);
      const row = h('div', { class: detected ? 'finding is-detected' : 'finding', 'data-id': a.id },
        h('div', { class: 'finding-top' },
          h('span', { class: 'finding-name' }, a.name),
          h('span', { class: 'finding-score num' }, h('b', {}, `${fmt(a.percentage)}%`), ' ', h('span', {}, `порог ${fmt(thr)}%`))),
        h('div', { class: 'bar', 'aria-hidden': 'true' },
          h('span', { class: 'bar-fill', style: `width:${Math.max(0, Math.min(100, a.percentage))}%` }),
          h('span', { class: 'bar-thr', style: `left:${Math.max(0, Math.min(100, thr))}%` })),
        meta.length ? h('p', { class: 'finding-meta' }, meta.join(' · ')) : null);
      if (onVerdict) row.append(Iris.verdictControls(a, verdicts[a.id], v => onVerdict(a.id, v), detected));
      return row;
    }));
  };

  async function studyScreen({ id }) {
    let study;
    try { study = (await api(`/api/studies/${encodeURIComponent(id)}`)).study; } catch (e) {
      if (e.status === 404) return Iris.notFound('Исследование не найдено', 'Возможно, его удалили или адрес набран с ошибкой.');
      throw e;
    }
    const r = study.result || {};
    const meta = study.study_meta || {};
    const quality = Object.values(r.quality || {})[0];
    const summary = r.summary || {};
    const code = study.patient_label;
    const patientHref = `/patients/${encodeURIComponent(code)}`;

    const facts = [
      Iris.EYE[study.eye_side] || study.eye_side,
      Iris.dateRu(meta.study_date || study.created_at),
      meta.study_location,
      study.study_name,
      r.model?.run ? `модель ${r.model.run}` : '',
      quality ? `качество ${quality.score}/100` : '',
    ].filter(Boolean);
    const warnings = quality?.warnings?.length ? h('p', { class: 'notice' }, `Снимок: ${quality.warnings.join('; ')}.`) : null;

    const findings = h('div', { class: 'findings' });
    const view = { study, findings };
    Iris.renderFindings(findings, r.analyses || [], r.comparison, (study.review || {}).verdicts || {}, null);

    const node = h('section', { class: 'study' },
      h('p', { class: 'crumbs' }, link(patientHref, {}, `← ${code}${study.patient_name ? ` · ${study.patient_name}` : ''}`)),
      h('div', { class: 'study-head' },
        h('div', {},
          h('h1', {}, `${code}${study.patient_name ? ` · ${study.patient_name}` : ''}`),
          h('p', { class: 'muted' }, facts.join(' · '))),
        h('div', { class: 'study-badges' },
          summary.level ? h('span', { class: `level-badge level-badge-${summary.level}` }, Iris.LEVEL[summary.level] || summary.level) : null,
          h('span', { class: `badge badge-${study.status}` }, Iris.STATUS[study.status] || study.status))),
      warnings,
      summary.title ? h('div', { class: `summary summary-${summary.level || 'unclear'}` },
        h('p', { class: 'summary-kicker' }, 'Итог модели, не диагноз'),
        h('h2', {}, summary.title), summary.text ? h('p', {}, summary.text) : null,
        summary.quality_note ? h('p', { class: 'muted' }, summary.quality_note) : null) : null,
      h('div', { class: 'study-grid' },
        imageViewer(study),
        h('div', { class: 'panel findings-panel' },
          h('div', { class: 'panel-head' }, h('h2', {}, 'Находки модели'), h('span', { class: 'muted' }, 'Оценка и порог · решение за врачом')),
          findings,
          h('div', { class: 'review-slot' }))));
    if (Iris.mountReview) Iris.mountReview(node, view);
    return node;
  }

  Iris.route('/studies/:id', studyScreen);
})();
