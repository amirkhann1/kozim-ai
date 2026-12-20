/* Icon set: one consistent 24px outline style (1.75 stroke). Usage: <i class="ic" data-icon="name"></i>.
   Hydrated on load and whenever new markup appears (study lists, reports, demo panels). */
(() => {
  const P = {
    'arrow-up-right': '<path d="M7 17 17 7M8 7h9v9"/>',
    'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
    'arrow-down': '<path d="M12 5v14M6 13l6 6 6-6"/>',
    'chevron-right': '<path d="m9 6 6 6-6 6"/>',
    'plus': '<path d="M12 5v14M5 12h14"/>',
    'upload': '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
    'retina': '<circle cx="12" cy="12" r="9"/><circle cx="15.2" cy="11" r="2"/><path d="M13.3 10.4C10.8 9.4 8.6 7.6 7.2 6M13.5 12.1c-2.4 1.1-4.6 2.8-5.9 4.7M11.2 11.3 5 11.6"/>',
    'oct': '<path d="M3 8.5c3 0 4.5 2.5 9 2.5s6-2.5 9-2.5M3 13c3 0 4.5 2.5 9 2.5s6-2.5 9-2.5M3 18h18"/>',
    'grid': '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>',
    'report': '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
    'history': '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3 4v4.5h4.5M12 8v4.2l3 1.8"/>',
    'home': '<path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1Z"/>',
    'folder': '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z"/>',
    'trend': '<path d="m3.5 16.5 5.5-5.5 4 4 7.5-7.5"/><path d="M14.5 7.5h6v6"/>',
    'user': '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',
    'shield': '<path d="M12 3.5 5 6.2v5.6c0 4.4 3 7.6 7 8.7 4-1.1 7-4.3 7-8.7V6.2Z"/><path d="m9.2 12.2 2 2 3.8-4"/>',
    'sliders': '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    'layers': '<path d="m12 4 8.5 4.5L12 13 3.5 8.5Z"/><path d="m3.5 12.5 8.5 4.5 8.5-4.5M3.5 16.5 12 21l8.5-4.5"/>',
    'id-card': '<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="9" cy="11" r="2.2"/><path d="M5.8 16c.6-1.6 1.8-2.4 3.2-2.4s2.6.8 3.2 2.4M14.5 10h3.5M14.5 13.5h2.5"/>',
    'key': '<circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.7-8.7M16 7l2.5 2.5M14 9l2 2"/>',
    'bell': '<path d="M6.5 9a5.5 5.5 0 0 1 11 0c0 6 2.5 7.5 2.5 7.5H4s2.5-1.5 2.5-7.5Z"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>',
    'database': '<ellipse cx="12" cy="6" rx="7.5" ry="2.8"/><path d="M4.5 6v12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V6M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8"/>',
    'eye': '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
    'mail': '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/>',
    'sidebar': '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15"/>',
    'logout': '<path d="M14.5 4.5h3a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-3M10 16.5 14.5 12 10 7.5M14.5 12H4"/>'
  };
  const svg = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" focusable="false">${P[name] || ''}</svg>`;
  function hydrate(root = document) {
    root.querySelectorAll?.('[data-icon]:empty').forEach(el => { el.innerHTML = svg(el.dataset.icon); });
  }
  window.KozimIcon = svg;
  hydrate();
  new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(node => {
    if (node.nodeType !== 1) return;
    if (node.matches?.('[data-icon]:empty')) node.innerHTML = svg(node.dataset.icon);
    hydrate(node);
  }))).observe(document.body, {childList: true, subtree: true});
})();

/* Progressive enhancements; clinical analysis stays in the existing app. */
(() => {
  /* Theme: light / dark, follows the system until the user chooses. */
  const root = document.documentElement;
  const toggle = document.querySelector('[data-theme-toggle]');
  const systemDark = matchMedia('(prefers-color-scheme: dark)');
  const icons = {
    dark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/></svg>',
    light: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/></svg>'
  };
  const currentTheme = () => root.getAttribute('data-theme') || (systemDark.matches ? 'dark' : 'light');
  function paintToggle() {
    if (!toggle) return;
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    toggle.innerHTML = icons[next];
    toggle.setAttribute('aria-label', next === 'dark' ? 'Включить тёмную тему' : 'Включить светлую тему');
    toggle.title = toggle.getAttribute('aria-label');
  }
  toggle?.addEventListener('click', () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    try { localStorage.setItem('kozim-theme', next); } catch (e) {}
    paintToggle();
  });
  systemDark.addEventListener?.('change', paintToggle);
  paintToggle();

  const menu = document.querySelector('.mobile-menu');
  const navigation = document.querySelector('#main-navigation');
  function closeMenu() {
    navigation.classList.remove('is-open');
    menu.setAttribute('aria-expanded', 'false');
    menu.setAttribute('aria-label', 'Открыть меню');
  }
  menu.addEventListener('click', () => {
    const open = menu.getAttribute('aria-expanded') !== 'true';
    navigation.classList.toggle('is-open', open);
    menu.setAttribute('aria-expanded', String(open));
    menu.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню');
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
      closeMenu(); menu.focus();
    }
  });
  const panels = {
    upload: '<h3>Начните с исследования</h3><p>Тип снимка определяет доступные оценки.</p><div class="ka-demo-upload"><b aria-hidden="true"><i class="ic" data-icon="upload" aria-hidden="true"></i></b><span>Место для вашего снимка</span><small>Глазное дно · ОКТ · другие исследования</small></div><p class="ka-demo-footnote">Это обзор. Для загрузки откройте страницу анализа.</p>',
    report: '<h3>Результат, который можно разобрать</h3><p>Каждая оценка сопровождается объяснением.</p><div class="ka-demo-report" aria-hidden="true"><div class="kz-gauge kz-gauge-lg"><svg viewBox="0 0 80 80"><circle class="kz-g-track" cx="40" cy="40" r="32"/><circle class="kz-g-value" cx="40" cy="40" r="32" pathLength="100" style="stroke-dashoffset:34"/><line class="kz-g-tick" x1="40" y1="2" x2="40" y2="14" transform="rotate(180 40 40)"/></svg><strong>66<small>%</small></strong></div><div class="ka-demo-bars"><div><span>Оценка</span><i style="--w:66%"></i></div><div><span>Порог</span><i style="--w:50%"></i></div><div><span>Запас</span><i style="--w:16%"></i></div><small>Пример интерфейса</small></div></div><div class="ka-demo-row"><b>Оценка модели</b><span class="ka-demo-chip">Зависит от снимка</span></div><div class="ka-demo-row"><b>Порог срабатывания</b><span>Для каждого модуля</span></div><div class="ka-demo-row"><b>Что означает результат</b><span>Подробное объяснение</span></div><p class="ka-demo-footnote">Здесь показана структура отчёта, а не медицинский результат.</p>',
    history: '<h3>Исследования в одном месте</h3><p>Возвращайтесь к снимкам и сохранённым отчётам.</p><div class="ka-demo-trend" aria-hidden="true"><svg viewBox="0 0 320 96"><path class="kz-grid-line" d="M0 24H320M0 48H320M0 72H320"/><path class="kz-demo-area" d="M10 70 C50 66 70 44 110 48 S170 64 210 40 S270 22 310 26 L310 96 L10 96 Z"/><path class="kz-demo-line" pathLength="100" d="M10 70 C50 66 70 44 110 48 S170 64 210 40 S270 22 310 26"/><circle cx="10" cy="70" r="4"/><circle cx="110" cy="48" r="4"/><circle cx="210" cy="40" r="4"/><circle cx="310" cy="26" r="5"/></svg><div><span>Янв</span><span>Апр</span><span>Июл</span><span>Окт</span></div></div><div class="ka-demo-row"><b><i class="ic" data-icon="retina" aria-hidden="true"></i> Глазное дно</b><span class="ka-demo-chip">Пример записи</span></div><div class="ka-demo-row"><b><i class="ic" data-icon="oct" aria-hidden="true"></i> ОКТ сетчатки</b><span class="ka-demo-chip">Пример записи</span></div><div class="ka-demo-row"><b><i class="ic" data-icon="history" aria-hidden="true"></i> Дата и сторона глаза</b><span>В карточке исследования</span></div><p class="ka-demo-footnote">Демонстрационная история. Данные пациентов не используются.</p>'
  };
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const content = document.querySelector('#ka-demo-content');
  document.querySelectorAll('[data-demo]').forEach(button => {
    button.addEventListener('click', () => {
      document.querySelectorAll('[data-demo]').forEach(other => other.setAttribute('aria-pressed', String(other === button)));
      content.innerHTML = panels[button.dataset.demo];
      if (!motion.matches && content.animate) content.animate([{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'translateY(0)'}],{duration:220,easing:'ease-out'});
    });
  });
  content.innerHTML = panels.upload;
  const form = document.querySelector('#ka-roi-form');
  form.addEventListener('submit', event => event.preventDefault());
  function calculate() {
    const volume = Number(document.querySelector('#ka-volume').value);
    const before = document.querySelector('#ka-before');
    const after = document.querySelector('#ka-after');
    document.querySelector('#ka-volume-value').textContent = String(volume);
    const output = document.querySelector('#ka-roi-output');
    const caption = document.querySelector('#ka-roi-caption');
    if (!before.validity.valid || !after.validity.valid) {
      output.textContent = '—'; caption.textContent = 'Введите время от 0 до 120 минут'; return;
    }
    const hours = volume * 22 * (Number(before.value) - Number(after.value)) / 60;
    const beforeHours = volume * 22 * Number(before.value) / 60;
    const afterHours = volume * 22 * Number(after.value) / 60;
    const peak = Math.max(beforeHours, afterHours, 1);
    const hoursCopy = value => value.toLocaleString('ru-RU', {maximumFractionDigits: 1}) + ' ч';
    document.querySelector('#ka-bar-before').style.width = `${Math.max(1, beforeHours / peak * 100)}%`;
    document.querySelector('#ka-bar-after').style.width = `${Math.max(1, afterHours / peak * 100)}%`;
    document.querySelector('#ka-bar-before-copy').textContent = hoursCopy(beforeHours);
    document.querySelector('#ka-bar-after-copy').textContent = hoursCopy(afterHours);
    output.textContent = Math.abs(hours).toLocaleString('ru-RU', {maximumFractionDigits:1}) + ' ч';
    caption.textContent = hours < 0 ? 'дополнительно требуется за 22 рабочих дня' : hours === 0 ? 'изменение времени за 22 рабочих дня' : 'высвобождается за 22 рабочих дня';
  }
  form.addEventListener('input', calculate); calculate();
  let observer;
  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      observer.unobserve(entry.target);
      if (!motion.matches && entry.target.animate) entry.target.animate([{opacity:0,transform:'translateY(18px)'},{opacity:1,transform:'translateY(0)'}],{duration:550,easing:'cubic-bezier(.22,1,.36,1)'});
    }), {threshold:.08});
  }
  function reveal() { document.querySelectorAll('.page.active [data-reveal]').forEach(el => observer?.observe(el)); }
  document.addEventListener('kozim:route', () => { closeMenu(); reveal(); });
  motion.addEventListener('change', () => {
    if (motion.matches) document.querySelectorAll('.ka-home [data-reveal], #ka-demo-content').forEach(el => el.getAnimations?.().forEach(animation => animation.cancel()));
  });
  reveal();
})();
/* ==========================================================================
   Motion & data-viz layer: counters, SVG charts, scroll reveals, spotlight.
   Pure SVG/DOM (no external libraries: the server CSP allows only 'self').
   Everything degrades to static content under prefers-reduced-motion.
   ========================================================================== */
(() => {
  const root = document.documentElement;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => motion.matches;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]));
  const clamp = (value, min = 0, max = 100) => Math.min(max, Math.max(min, Number(value) || 0));
  const fmt = value => Math.round(value).toLocaleString('ru-RU');
  const ease = t => 1 - Math.pow(1 - t, 4);
  let uid = 0;
  root.classList.add('kz-motion');

  /* ---------- Counters ---------- */
  function tween(el, to, from = 0, duration = 1300) {
    if (!el) return;
    cancelAnimationFrame(el._kzFrame);
    el.dataset.shown = String(to);
    if (still() || from === to) { el.textContent = fmt(to); return; }
    const start = performance.now();
    const step = now => {
      const t = Math.min(1, (now - start) / duration);
      el.textContent = fmt(from + (to - from) * ease(t));
      if (t < 1) el._kzFrame = requestAnimationFrame(step);
    };
    el._kzFrame = requestAnimationFrame(step);
  }
  /* Animate elements whose text was just set to a new number (cabinet metrics). */
  function countUp(elements) {
    elements.forEach(el => {
      if (!el) return;
      const to = Number(String(el.textContent).replace(/\s/g, ''));
      if (!Number.isFinite(to)) return;
      const from = el.dataset.shown === undefined ? 0 : Number(el.dataset.shown);
      tween(el, to, from, 900);
    });
  }
  const countObserver = 'IntersectionObserver' in window ? new IntersectionObserver(entries => entries.forEach(entry => {
    if (!entry.isIntersecting) return;
    countObserver.unobserve(entry.target);
    entry.target.dataset.counted = '1';
    tween(entry.target, Number(entry.target.dataset.count), 0);
  }), {threshold: .4}) : null;
  function watchCounts() {
    document.querySelectorAll('[data-count]').forEach(el => {
      if (el.dataset.counted) return;
      if (!countObserver || still()) { el.textContent = fmt(Number(el.dataset.count)); return; }
      el.textContent = '0';
      countObserver.observe(el);
    });
  }
  /* Live values arrived from /api/status: update counters already shown. */
  function refreshCounts() {
    document.querySelectorAll('[data-count]').forEach(el => {
      const to = Number(el.dataset.count);
      if (el.dataset.counted) tween(el, to, Number(el.dataset.shown) || 0, 700);
      else if (!countObserver || still()) el.textContent = fmt(to);
    });
  }

  /* ---------- Reveal: deferred animations + staggered grids ---------- */
  const revealObserver = 'IntersectionObserver' in window ? new IntersectionObserver(entries => entries.forEach(entry => {
    if (!entry.isIntersecting) return;
    revealObserver.unobserve(entry.target);
    entry.target.classList.add('is-in');
  }), {threshold: .15, rootMargin: '0px 0px -40px 0px'}) : null;
  function watchReveals() {
    document.querySelectorAll('[data-stagger], .kz-defer').forEach(el => {
      if (el.classList.contains('is-in')) return;
      if (el.hasAttribute('data-stagger')) [...el.children].forEach((child, index) => child.style.setProperty('--i', index));
      if (!revealObserver) el.classList.add('is-in'); else revealObserver.observe(el);
    });
  }

  /* ---------- Spotlight that follows the pointer on cards ---------- */
  const spotSelector = '.ka-bento article, .ka-number, .data-stat, .fact-panel, .kz-chart-card, .portal-card, .overview-metric, .metric, .security-item, .result-card, .ka-calculator, .gate';
  document.addEventListener('pointermove', event => {
    const card = event.target.closest?.(spotSelector);
    if (!card) return;
    card.classList.add('kz-spot');
    const box = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${event.clientX - box.left}px`);
    card.style.setProperty('--my', `${event.clientY - box.top}px`);
  }, {passive: true});

  /* ---------- Header: scroll progress + raised state ---------- */
  const header = document.querySelector('header');
  const bar = document.createElement('span');
  bar.className = 'kz-scroll-progress';
  bar.setAttribute('aria-hidden', 'true');
  header?.appendChild(bar);
  let ticking = false;
  function onScroll() {
    ticking = false;
    const max = document.documentElement.scrollHeight - innerHeight;
    bar.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 0})`;
    header?.classList.toggle('is-raised', scrollY > 8);
  }
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, {passive: true});
  onScroll();

  /* ---------- Hero: subtle parallax of the optical lens ---------- */
  const optics = document.querySelector('.ka-optics');
  optics?.addEventListener('pointermove', event => {
    if (still()) return;
    const box = optics.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - .5;
    const y = (event.clientY - box.top) / box.height - .5;
    optics.style.setProperty('--px', `${(x * 14).toFixed(1)}px`);
    optics.style.setProperty('--py', `${(y * 14).toFixed(1)}px`);
  });
  optics?.addEventListener('pointerleave', () => { optics.style.setProperty('--px', '0px'); optics.style.setProperty('--py', '0px'); });

  /* ---------- Chart builders ---------- */
  const palette = ['var(--viz-1)', 'var(--viz-2)', 'var(--viz-3)', 'var(--viz-4)', 'var(--viz-5)', 'var(--viz-6)', 'var(--viz-7)'];

  /* Radial score gauge with optional threshold tick (0–100). */
  function gauge(value, threshold = null) {
    const v = clamp(value);
    const tick = threshold === null || threshold === undefined || !Number.isFinite(Number(threshold)) ? '' : `<line class="kz-g-tick" x1="40" y1="2" x2="40" y2="14" transform="rotate(${clamp(threshold) * 3.6} 40 40)"><title>Порог ${clamp(threshold)}%</title></line>`;
    return `<div class="kz-gauge" role="img" aria-label="Оценка модели ${esc(value)}%"><svg viewBox="0 0 80 80" aria-hidden="true"><circle class="kz-g-track" cx="40" cy="40" r="32"/><circle class="kz-g-value" cx="40" cy="40" r="32" pathLength="100" style="stroke-dashoffset:${(100 - v).toFixed(2)}"/>${tick}</svg><strong>${esc(value)}<small>%</small></strong></div>`;
  }
  function miniRing(value) {
    const v = clamp(value);
    return `<svg class="kz-mini-ring" viewBox="0 0 36 36" aria-hidden="true"><circle class="kz-g-track" cx="18" cy="18" r="14"/><circle class="kz-g-value" cx="18" cy="18" r="14" pathLength="100" style="stroke-dashoffset:${(100 - v).toFixed(2)}"/></svg>`;
  }

  /* Horizontal bars: rows = [{label, value, note?}] */
  function hbars(el, rows, unit = '') {
    if (!el) return;
    const max = Math.max(...rows.map(row => row.value), 1);
    el.innerHTML = rows.map((row, index) => `<div class="kz-hbar" style="--d:${index * 70}ms"><span title="${esc(row.note || row.label)}">${esc(row.label)}</span><div class="kz-hbar-track"><i style="--w:${Math.max(1.5, row.value / max * 100).toFixed(2)}%;--c:${palette[index % palette.length]}"></i></div><b>${fmt(row.value)}${unit}</b></div>`).join('');
  }

  /* Donut: segments = [{label, value, color?}] */
  function donut(el, segments, center = '', sub = '') {
    if (!el) return;
    const total = segments.reduce((sum, item) => sum + item.value, 0);
    let offset = 0;
    const arcs = total ? segments.map((item, index) => {
      const len = item.value / total * 100;
      const gap = segments.length > 1 ? Math.min(1.2, len / 3) : 0;
      const arc = `<circle class="kz-donut-seg" cx="60" cy="60" r="46" pathLength="100" style="stroke:${item.color || palette[index % palette.length]};stroke-dasharray:${Math.max(0, len - gap).toFixed(2)} ${(100 - Math.max(0, len - gap)).toFixed(2)};stroke-dashoffset:${(-offset).toFixed(2)};--d:${index * 90}ms"><title>${esc(item.label)}: ${fmt(item.value)}</title></circle>`;
      offset += len;
      return arc;
    }).join('') : '';
    const legend = segments.map((item, index) => `<li><i style="background:${item.color || palette[index % palette.length]}"></i><span>${esc(item.label)}</span><b>${fmt(item.value)}</b><em>${total ? Math.round(item.value / total * 100) : 0}%</em></li>`).join('');
    el.innerHTML = `<div class="kz-donut"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="kz-donut-track" cx="60" cy="60" r="46"/>${arcs}</svg><div class="kz-donut-center"><strong>${esc(center)}</strong><span>${esc(sub)}</span></div></div><ul class="kz-legend">${legend || '<li class="kz-legend-empty">Пока нет данных</li>'}</ul>`;
  }

  /* Cabinet: studies per month, last 6 months. */
  function activity(el, studies = []) {
    if (!el) return;
    const now = new Date();
    const months = Array.from({length: 6}, (_, index) => new Date(now.getFullYear(), now.getMonth() - 5 + index, 1));
    const counts = months.map(month => studies.filter(study => {
      const date = new Date(study.created_at);
      return date.getFullYear() === month.getFullYear() && date.getMonth() === month.getMonth();
    }).length);
    const max = Math.max(...counts, 1);
    const label = new Intl.DateTimeFormat('ru-RU', {month: 'short'});
    el.innerHTML = `<div class="kz-cols">${months.map((month, index) => `<div class="kz-col ${index === months.length - 1 ? 'is-current' : ''}" style="--d:${index * 60}ms"><b>${counts[index] || ''}</b><div class="kz-col-track"><i style="--h:${counts[index] ? Math.max(8, counts[index] / max * 100) : 3}%"></i></div><span>${esc(label.format(month).replace('.', ''))}</span></div>`).join('')}</div>${studies.length ? '' : '<p class="kz-card-sub kz-empty-note">Здесь появится активность после первого исследования.</p>'}`;
  }
  function typeDonut(el, studies = []) {
    if (!el) return;
    const groups = new Map();
    studies.forEach(study => groups.set(study.study_name || study.study_type, (groups.get(study.study_name || study.study_type) || 0) + 1));
    const segments = [...groups.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({label, value}));
    donut(el, segments, String(studies.length), studies.length === 1 ? 'исследование' : 'исследований');
  }

  /* Smooth trend line (Catmull-Rom → cubic Bézier). points = [{percentage, created_at}] */
  function smoothPath(coords) {
    if (coords.length < 2) return '';
    let d = `M${coords[0][0]},${coords[0][1]}`;
    for (let i = 0; i < coords.length - 1; i += 1) {
      const p0 = coords[i - 1] || coords[i], p1 = coords[i], p2 = coords[i + 1], p3 = coords[i + 2] || p2;
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
    }
    return d;
  }
  function trend(points, name) {
    const id = `kzTrend${uid += 1}`;
    const width = 640, height = 230, left = 40, right = 18, top = 18, bottom = 34;
    const x = index => points.length === 1 ? width / 2 : left + index * ((width - left - right) / (points.length - 1));
    const y = value => top + (1 - clamp(value) / 100) * (height - top - bottom);
    const coords = points.map((point, index) => [x(index), y(point.percentage)]);
    const line = smoothPath(coords);
    const area = `${line} L${coords.at(-1)[0]},${height - bottom} L${coords[0][0]},${height - bottom} Z`;
    const day = new Intl.DateTimeFormat('ru-RU', {day: '2-digit', month: 'short'});
    const full = new Intl.DateTimeFormat('ru-RU', {day: '2-digit', month: 'long', year: 'numeric'});
    const first = points[0].percentage, last = points.at(-1).percentage;
    const delta = Math.round((last - first) * 10) / 10;
    const grid = [0, 25, 50, 75, 100].map(v => `<line class="kz-grid-line${v === 50 ? ' is-mid' : ''}" x1="${left}" x2="${width - right}" y1="${y(v)}" y2="${y(v)}"/><text class="kz-axis" x="${left - 10}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('');
    const step = Math.max(1, Math.ceil(points.length / 6));
    const labels = points.map((point, index) => (index % step === 0 || index === points.length - 1) ? `<text class="kz-axis" x="${x(index)}" y="${height - 10}" text-anchor="middle">${esc(day.format(new Date(point.created_at)).replace('.', ''))}</text>` : '').join('');
    const dots = points.map((point, index) => `<circle class="kz-trend-dot" cx="${x(index)}" cy="${y(point.percentage)}" r="5" style="--d:${600 + index * 80}ms" tabindex="0" data-tip="${esc(full.format(new Date(point.created_at)))}" data-value="${esc(point.percentage)}"><title>${esc(full.format(new Date(point.created_at)))}: ${esc(point.percentage)}%</title></circle>`).join('');
    return `<div class="kz-trend"><div class="kz-trend-head"><strong>${esc(name)}</strong><span class="kz-trend-value">${esc(last)}%<em class="${delta > 0 ? 'up' : delta < 0 ? 'down' : ''}">${delta > 0 ? '▲ +' : delta < 0 ? '▼ ' : ''}${delta} п.п.</em></span></div><div class="kz-trend-plot"><svg class="kz-trend-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Динамика оценки: ${esc(name)}"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--viz-1)" stop-opacity=".32"/><stop offset="1" stop-color="var(--viz-1)" stop-opacity="0"/></linearGradient></defs>${grid}<path class="kz-trend-area" d="${area}" fill="url(#${id})"/><path class="kz-trend-line" d="${line}" pathLength="100"/>${dots}${labels}</svg><div class="kz-tip" role="status"></div></div><p>Изменение оценки модели — не доказательство прогрессирования заболевания. Пунктир — отметка 50%.</p></div>`;
  }
  function bindTrend(container) {
    container?.querySelectorAll('.kz-trend-plot').forEach(plot => {
      const tip = plot.querySelector('.kz-tip');
      const show = dot => {
        const box = plot.getBoundingClientRect(), d = dot.getBoundingClientRect();
        tip.innerHTML = `<b>${esc(dot.dataset.value)}%</b><span>${esc(dot.dataset.tip)}</span>`;
        tip.style.left = `${d.left - box.left + d.width / 2}px`;
        tip.style.top = `${d.top - box.top}px`;
        tip.classList.add('visible');
      };
      plot.querySelectorAll('.kz-trend-dot').forEach(dot => {
        dot.addEventListener('pointerenter', () => show(dot));
        dot.addEventListener('focus', () => show(dot));
        dot.addEventListener('pointerleave', () => tip.classList.remove('visible'));
        dot.addEventListener('blur', () => tip.classList.remove('visible'));
      });
    });
  }

  window.KozimCharts = {gauge, miniRing, hbars, donut, activity, typeDonut, trend, bindTrend, countUp, refreshCounts};

  /* ---------- Problem page: corpus composition (report of 2026-08-03) ---------- */
  hbars(document.querySelector('#corpus-chart'), [
    {label: 'ОКТ переднего отрезка', value: 6112},
    {label: 'Щелевая лампа', value: 2453},
    {label: 'ОКТ сетчатки', value: 1687},
    {label: 'Глазное дно (цвет)', value: 1547},
    {label: 'Топография роговицы', value: 1407},
    {label: 'UWF глазное дно', value: 700},
    {label: 'ОКТ-ангиография', value: 282},
    {label: 'Хирургическое видео', value: 80}
  ]);
  donut(document.querySelector('#coverage-donut'), [
    {label: 'Данные собраны', value: 8, color: 'var(--viz-1)'},
    {label: 'Проверка лицензии', value: 1, color: 'var(--viz-3)'},
    {label: 'Нужны партнёры', value: 7, color: 'var(--viz-7)'}
  ], '8 / 16', 'с данными');
  document.querySelectorAll('#corpus-chart, #coverage-donut, .ka-numbers, .ka-history-card, .ka-calculator, .ka-bento-card').forEach(el => el.classList.add('kz-defer'));

  /* Already-rendered cabinet data (design.js runs after the inline app script). */
  if (typeof app !== 'undefined' && app.user && Array.isArray(app.studies)) {
    activity(document.querySelector('#overview-activity'), app.studies);
    typeDonut(document.querySelector('#overview-types-chart'), app.studies);
  } else {
    activity(document.querySelector('#overview-activity'), []);
    typeDonut(document.querySelector('#overview-types-chart'), []);
  }

  watchCounts();
  watchReveals();
  document.addEventListener('kozim:route', () => { watchCounts(); watchReveals(); });
  motion.addEventListener?.('change', () => document.querySelectorAll('[data-count]').forEach(el => { el.textContent = fmt(Number(el.dataset.count)); }));
})();

/* Cabinet: sliding active-tab indicator in the sidebar. */
(() => {
  const sidebar = document.querySelector('.cabinet-sidebar');
  const indicator = sidebar?.querySelector('.cabinet-indicator');
  if (!sidebar || !indicator) return;
  function place() {
    const active = sidebar.querySelector('.cabinet-tab.active');
    if (!active || !active.offsetParent) return;
    const horizontal = getComputedStyle(sidebar).flexDirection === 'row';
    indicator.style.width = `${active.offsetWidth}px`;
    indicator.style.height = `${active.offsetHeight}px`;
    indicator.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
    indicator.classList.toggle('is-row', horizontal);
    indicator.classList.add('is-ready');
  }
  const tabObserver = new MutationObserver(place);
  sidebar.querySelectorAll('.cabinet-tab').forEach(tab => tabObserver.observe(tab, {attributes: true, attributeFilter: ['class']}));
  addEventListener('resize', place);
  document.addEventListener('kozim:route', () => requestAnimationFrame(place));
  new MutationObserver(() => requestAnimationFrame(place)).observe(document.querySelector('#cabinet-workspace'), {attributes: true, attributeFilter: ['class']});
  requestAnimationFrame(place);
})();

/* ==========================================================================
   Articles about eye health + colour palettes
   ========================================================================== */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const ARTICLES = [
    {id: 'glaucoma', tag: 'Зрительный нерв', icon: 'eye', min: 4, hue: 'a', title: 'Глаукома: «тихий вор» зрения',
      lead: 'Заболевание, которое годами может не давать симптомов, пока не будет потеряна заметная часть поля зрения.',
      body: [['Что происходит', 'При глаукоме постепенно повреждается зрительный нерв. Часто это связано с повышенным внутриглазным давлением, но бывает и при нормальном давлении. Сначала страдает периферическое зрение, поэтому человек долго ничего не замечает.'],
             ['Кто в группе риска', 'Люди старше 40 лет, при глаукоме у близких родственников, высокой близорукости, диабете, а также после травм глаза и длительного приёма гормональных препаратов.'],
             ['Как выявляют', 'Измерение внутриглазного давления, осмотр диска зрительного нерва, ОКТ и исследование полей зрения. После 40 лет полезно проверяться регулярно, даже если ничего не беспокоит.'],
             ['Почему важно не тянуть', 'Утраченное из-за глаукомы зрение не восстанавливается. Капли, лазер или операция позволяют замедлить или остановить повреждение, если начать лечение вовремя.']],
      urgent: 'Сильная боль в глазу, покраснение, затуманивание, радужные круги вокруг источников света, головная боль и тошнота — признаки острого приступа. Нужна неотложная помощь.'},
    {id: 'dr', tag: 'Сетчатка', icon: 'retina', min: 4, hue: 'b', title: 'Диабет и глаза: диабетическая ретинопатия',
      lead: 'Одна из частых причин потери зрения у людей трудоспособного возраста — и одна из самых предотвратимых.',
      body: [['Что происходит', 'Высокий уровень сахара повреждает мелкие сосуды сетчатки. Появляются кровоизлияния, участки отёка, а на поздних стадиях — новые хрупкие сосуды, которые могут кровоточить.'],
             ['Почему коварна', 'На ранних стадиях зрение остаётся хорошим. Когда появляются жалобы, изменения часто уже выраженные. Поэтому при диабете нужен осмотр глазного дна раз в год, даже без жалоб.'],
             ['Что помогает', 'Контроль сахара, давления и холестерина замедляет развитие болезни. При необходимости применяют лазерное лечение и внутриглазные инъекции — особенно при отёке макулы.']],
      urgent: 'Резкое ухудшение зрения, «пелена» или много тёмных пятен перед глазом у человека с диабетом — повод обратиться к офтальмологу в ближайшее время.'},
    {id: 'amd', tag: 'Сетчатка', icon: 'oct', min: 3, hue: 'c', title: 'Возрастная макулярная дегенерация',
      lead: 'Поражает центр сетчатки — зону, отвечающую за чтение, узнавание лиц и мелкие детали.',
      body: [['Что происходит', 'С возрастом в макуле накапливаются изменения (друзы), ткань истончается. Бывает «сухая» форма, развивающаяся медленно, и «влажная», при которой под сетчаткой растут патологические сосуды и зрение может ухудшиться за недели.'],
             ['Факторы риска', 'Возраст старше 50–55 лет, курение, наследственность, сердечно-сосудистые заболевания.'],
             ['Простая проверка дома', 'Сетка Амслера: если прямые линии кажутся волнистыми или в центре появилось пятно — это повод не откладывать визит к врачу.'],
             ['Лечение', 'Влажную форму лечат инъекциями в глаз, которые помогают сохранить зрение, если начать вовремя. Отказ от курения снижает риск прогрессирования.']],
      urgent: 'Внезапное искажение прямых линий или тёмное пятно в центре зрения — обратитесь к офтальмологу в течение нескольких дней, лучше раньше.'},
    {id: 'keratoconus', tag: 'Роговица', icon: 'grid', min: 3, hue: 'd', title: 'Кератоконус: когда роговица меняет форму',
      lead: 'Чаще проявляется в подростковом и молодом возрасте и может быстро прогрессировать.',
      body: [['Что происходит', 'Роговица истончается и выпячивается конусом. Из-за этого растёт астигматизм, зрение становится размытым и «двоящимся», очки приходится часто менять.'],
             ['Как выявляют', 'Топография или томография роговицы показывает изменения формы ещё до выраженных жалоб. Важно сравнивать карты в динамике.'],
             ['Что помогает', 'Кросслинкинг роговицы может остановить прогрессирование. Для зрения подбирают специальные контактные линзы. Важно не тереть глаза — это ускоряет развитие болезни.']],
      urgent: 'Если у подростка быстро меняются очки или появился сильный астигматизм — стоит сделать топографию роговицы.'},
    {id: 'myopia', tag: 'Дети', icon: 'user', min: 3, hue: 'b', title: 'Близорукость у детей: как замедлить',
      lead: 'Число близоруких детей растёт по всему миру. Высокая миопия во взрослом возрасте повышает риск серьёзных заболеваний сетчатки.',
      body: [['Почему это важно', 'Чем раньше начинается близорукость, тем сильнее она может стать. При высокой миопии выше риск отслойки сетчатки, глаукомы и изменений макулы.'],
             ['Что помогает', 'Не меньше 2 часов в день на улице при дневном свете. Перерывы при работе вблизи: каждые 20 минут смотреть вдаль 20 секунд. Расстояние до экрана и книги — не меньше 30–40 см.'],
             ['Контроль', 'Регулярные проверки у детского офтальмолога. Сейчас есть методы, которые замедляют прогрессирование, — их подбирает врач.']],
      urgent: 'Ребёнок щурится, близко подносит книгу или телефон, жалуется на головную боль — запишитесь на проверку зрения.'},
    {id: 'detachment', tag: 'Неотложно', icon: 'shield', min: 2, hue: 'e', title: 'Отслойка сетчатки: признаки, с которыми нельзя ждать',
      lead: 'Неотложное состояние: чем быстрее помощь, тем больше шансов сохранить зрение.',
      body: [['Что происходит', 'Сетчатка отделяется от подлежащих тканей и перестаёт нормально работать. Риск выше при высокой близорукости, после травм и операций на глазу.'],
             ['Тревожные признаки', 'Вспышки света, внезапное появление множества новых «мушек», тень или «занавес», который надвигается с одной стороны поля зрения.'],
             ['Что делать', 'Обратиться к офтальмологу или в неотложную помощь в тот же день. Лечение — лазерное или хирургическое, и его результат сильно зависит от времени.']],
      urgent: 'Вспышки, много новых мушек или «занавес» перед глазом — это повод обратиться за помощью сегодня, не откладывая.'}
  ];
  const ICON = name => `<i class="ic" data-icon="${name}" aria-hidden="true"></i>`;
  const card = a => `<button type="button" class="ar-card ar-hue-${a.hue}" data-article="${a.id}"><span class="ar-art">${ICON(a.icon)}</span><span class="ar-meta"><b>${esc(a.tag)}</b><small>${a.min} мин чтения</small></span><strong>${esc(a.title)}</strong><span class="ar-lead">${esc(a.lead)}</span><span class="ar-more">Читать ${ICON('arrow-right')}</span></button>`;
  function open(id) {
    const a = ARTICLES.find(x => x.id === id);
    if (!a) return;
    $('#article-kicker').textContent = `IRIS · ${a.tag.toUpperCase()} · ${a.min} МИН`;
    $('#article-title').textContent = a.title;
    $('#article-body').innerHTML = `<header class="ar-hero ar-hue-${a.hue}"><span class="ar-art">${ICON(a.icon)}</span><h2>${esc(a.title)}</h2><p>${esc(a.lead)}</p></header>${a.body.map(([h, p]) => `<section><h3>${esc(h)}</h3><p>${esc(p)}</p></section>`).join('')}<aside class="ar-urgent"><b>Когда не откладывать</b><p>${esc(a.urgent)}</p></aside><p class="ar-disclaimer">Материал носит ознакомительный характер и не заменяет консультацию офтальмолога.</p><div class="ar-next"><a class="btn btn-primary" href="/analysis" data-route>Проанализировать снимок ${ICON('arrow-up-right')}</a></div>`;
    $('#article-body a[data-route]').addEventListener('click', e => { e.preventDefault(); document.querySelector('#article-modal [data-close]').click(); history.pushState({}, '', '/analysis'); dispatchEvent(new PopStateEvent('popstate')); });
    $('#article-modal').classList.add('visible');
    document.body.classList.add('modal-open');
    $('.ar-reader').scrollTop = 0;
  }
  document.addEventListener('click', e => { const b = e.target.closest?.('[data-article]'); if (b) open(b.dataset.article); });
  const home = $('#ar-home-list');
  if (home) home.innerHTML = ['glaucoma', 'dr', 'detachment'].map(id => card(ARTICLES.find(a => a.id === id))).join('');
  const list = $('#ar-list'), filters = $('#ar-filters');
  const tags = ['Все', ...new Set(ARTICLES.map(a => a.tag))];
  function render(tag) {
    list.innerHTML = ARTICLES.filter(a => tag === 'Все' || a.tag === tag).map(card).join('');
    filters.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tag === tag)));
  }
  if (list && filters) {
    filters.innerHTML = tags.map(t => `<button type="button" role="tab" data-tag="${esc(t)}">${esc(t)}</button>`).join('');
    filters.addEventListener('click', e => { const b = e.target.closest('button'); if (b) render(b.dataset.tag); });
    render('Все');
  }

  /* Colour palettes */
  const PALETTES = [['emerald', 'Изумруд', '#2f9e7a'], ['ocean', 'Океан', '#2f7fd1'], ['amethyst', 'Аметист', '#8a5cd6'], ['coral', 'Коралл', '#e0684b']];
  const root = document.documentElement;
  const picker = $('.palette-picker'), menu = $('.palette-menu'), toggle = $('.palette-toggle');
  function apply(id) {
    if (id === 'emerald') root.removeAttribute('data-palette'); else root.setAttribute('data-palette', id);
    try { localStorage.setItem('iris-palette', id); } catch (e) {}
    menu?.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.palette === id)));
  }
  if (picker) {
    menu.innerHTML = PALETTES.map(([id, name, color]) => `<button type="button" role="menuitemradio" data-palette="${id}"><i style="background:${color}"></i>${name}</button>`).join('');
    let saved = 'emerald';
    try { saved = localStorage.getItem('iris-palette') || 'emerald'; } catch (e) {}
    apply(saved);
    toggle.addEventListener('click', () => { const open = !picker.classList.contains('is-open'); picker.classList.toggle('is-open', open); toggle.setAttribute('aria-expanded', String(open)); });
    menu.addEventListener('click', e => { const b = e.target.closest('[data-palette]'); if (!b) return; apply(b.dataset.palette); picker.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false'); });
    document.addEventListener('click', e => { if (!picker.contains(e.target)) { picker.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false'); } });
  }
})();

/* App shell: page title in the top bar follows the current route. */
(() => {
  const titles = {'/': ['Iris', 'Главная'], '/analysis': ['Новое исследование', 'Анализ снимка'], '/cabinet': ['Личное пространство', 'Кабинет'], '/articles': ['Здоровье глаз', 'Статьи'], '/problem': ['Почему Iris', 'О проекте']};
  const eyebrow = document.querySelector('#topbar-eyebrow'), title = document.querySelector('#topbar-title');
  function update(path) {
    const [kicker, name] = titles[path] || titles['/'];
    if (eyebrow) eyebrow.textContent = kicker;
    if (title) title.textContent = name;
    document.body.dataset.route = path === '/' ? 'home' : path.slice(1);
  }
  document.addEventListener('kozim:route', event => update(event.detail));
  update((location.pathname.replace(/\/$/, '') || '/'));
})();

/* Sidebar collapse / expand (desktop). Remembered between visits; Cmd/Ctrl+B toggles. */
(() => {
  const root = document.documentElement;
  const button = document.querySelector('.sb-toggle');
  if (!button) return;
  function paint() {
    const collapsed = root.classList.contains('sb-collapsed');
    button.setAttribute('aria-expanded', String(!collapsed));
    button.setAttribute('aria-label', collapsed ? 'Развернуть боковую панель' : 'Свернуть боковую панель');
    button.title = collapsed ? 'Развернуть панель (⌘B)' : 'Свернуть панель (⌘B)';
  }
  function toggle() {
    root.classList.add('sb-animating');
    root.classList.toggle('sb-collapsed');
    try { localStorage.setItem('iris-sidebar', root.classList.contains('sb-collapsed') ? 'collapsed' : 'open'); } catch (e) {}
    paint();
    setTimeout(() => root.classList.remove('sb-animating'), 400);
  }
  button.addEventListener('click', toggle);
  document.addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'b' && !event.target.closest?.('input, textarea, select, [contenteditable]')) {
      event.preventDefault();
      toggle();
    }
  });
  paint();
})();
