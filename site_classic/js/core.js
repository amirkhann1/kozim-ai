/* Iris core: API client, DOM builder, router, shell, dialogs, formatting.
   Every screen script registers its routes with Iris.route(). API values reach the page as text only. */
(() => {
  const Iris = window.Iris = { user: null, status: null, notice: '' };
  const $ = sel => document.querySelector(sel);

  /* ---------- API ---------- */
  class ApiError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }
  Iris.ApiError = ApiError;

  function showBanner(on) { $('#banner').hidden = !on; }

  Iris.api = async function api(path, { method = 'GET', body } = {}) {
    let res;
    try {
      res = await fetch(path, {
        method, credentials: 'same-origin',
        headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      showBanner(true);
      throw new ApiError(0, 'Нет связи с сервером Iris');
    }
    showBanner(false);
    let data = {};
    try { data = await res.json(); } catch (e) { /* empty body */ }
    if (!res.ok) {
      if (res.status === 401 && path !== '/api/me' && path !== '/api/login') {
        Iris.user = null;
        Iris.notice = 'Сессия закончилась, войдите снова';
        guard = null;
        Iris.go('/login', { replace: true });
      }
      throw new ApiError(res.status, data.message || `Ошибка сервера (${res.status})`);
    }
    return data;
  };

  /* ---------- DOM ---------- */
  function append(el, kids) {
    for (const k of kids.flat(Infinity)) {
      if (k === null || k === undefined || k === false) continue;
      el.append(k instanceof Node ? k : document.createTextNode(String(k)));
    }
  }
  function build(el, attrs, kids) {
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'class') el.setAttribute('class', v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked' || k === 'selected') el[k] = true;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    append(el, kids);
    return el;
  }
  Iris.h = (tag, attrs, ...kids) => build(document.createElement(tag), attrs, kids);
  Iris.svg = (tag, attrs, ...kids) => build(document.createElementNS('http://www.w3.org/2000/svg', tag), attrs, kids);
  Iris.link = (href, attrs, ...kids) => Iris.h('a', { ...attrs, href, 'data-link': '' }, ...kids);
  const h = Iris.h;

  Iris.notFound = (title, text = '') => h('section', { class: 'empty' },
    h('h1', {}, title), text ? h('p', {}, text) : null, h('p', {}, Iris.link('/patients', { class: 'btn' }, 'К пациентам')));

  /* ---------- formatting ---------- */
  Iris.plural = (n, [one, few, many]) => {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  };
  Iris.ageOf = birth => {
    if (!birth) return '';
    const b = new Date(`${birth}T00:00:00`), t = new Date();
    if (Number.isNaN(b.getTime())) return '';
    let y = t.getFullYear() - b.getFullYear();
    if (t.getMonth() < b.getMonth() || (t.getMonth() === b.getMonth() && t.getDate() < b.getDate())) y -= 1;
    return `${y} ${Iris.plural(y, ['год', 'года', 'лет'])}`;
  };
  Iris.dateRu = value => {
    if (!value) return '';
    const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('ru-RU');
  };
  Iris.today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  Iris.EYE = { right: 'Правый (OD)', left: 'Левый (OS)', both: 'Оба (OU)', unknown: 'Не указан' };
  Iris.STATUS = { ai: 'Ждёт проверки', draft: 'Черновик', reviewed: 'Подписано' };
  Iris.LEVEL = { ok: 'Без находок модели', unclear: 'Неясно', attention: 'Есть находки', urgent: 'Срочно' };
  Iris.SEX = { m: 'муж.', f: 'жен.' };
  Iris.EYE_PHRASE = { right: 'правый глаз (OD)', left: 'левый глаз (OS)', both: 'оба глаза (OU)', unknown: 'глаз не указан' };

  /* ---------- toast and confirm ---------- */
  let toastTimer;
  Iris.toast = text => {
    const t = $('#toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 3500);
  };
  Iris.confirmDialog = (text, { ok = 'Да', cancel = 'Отмена', danger = false } = {}) => new Promise(resolve => {
    const dlg = $('#confirm');
    if (dlg.open || document.querySelector('dialog[open]')) { resolve(false); return; }
    $('#confirm-text').textContent = text;
    $('#confirm-ok').textContent = ok;
    $('#confirm-cancel').textContent = cancel;
    $('#confirm-ok').classList.toggle('btn-danger', danger);
    dlg.returnValue = '';
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
    dlg.showModal();
    $('#confirm-cancel').focus();
  });

  /* ---------- router ---------- */
  const routes = [];
  let guard = null, navToken = 0, current = location.pathname + location.search, offline = false;
  Iris.route = (pattern, render, { open = false } = {}) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:([a-z]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
    routes.push({ re, keys, render, open });
  };
  Iris.beforeLeave = fn => { guard = fn; };
  async function mayLeave() {
    if (!guard) return true;
    const ok = await guard();
    if (ok) guard = null;
    return ok;
  }
  Iris.go = async (path, { replace = false } = {}) => {
    if (!(await mayLeave())) return;
    history[replace ? 'replaceState' : 'pushState']({}, '', path);
    await render();
  };
  Iris.refresh = () => render();

  async function render() {
    const token = ++navToken;
    guard = null;
    let url = new URL(location.href);
    if (url.pathname === '/' || url.pathname === '') {
      history.replaceState({}, '', Iris.user ? '/patients' : '/login');
      url = new URL(location.href);
    }
    let match = null;
    const params = {};
    for (const r of routes) {
      const m = r.re.exec(url.pathname);
      if (m) { match = r; r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); }); break; }
    }
    const open = Boolean(match && match.open);
    if (!open && !Iris.user && offline) {
      renderShell(true);
      $('#screen').replaceChildren(h('section', { class: 'empty load-error' }, h('h1', { tabindex: -1 }, 'Нет связи с сервером Iris'),
        h('p', {}, 'Запустите Iris.bat и нажмите «Повторить» в жёлтой полосе сверху.')));
      return;
    }
    if (!open && !Iris.user) {
      history.replaceState({}, '', '/login');
      return render();
    }
    if (open && Iris.user) {
      history.replaceState({}, '', '/patients');
      return render();
    }
    current = location.pathname + location.search;
    renderShell(open);
    let node;
    try {
      node = match ? await match.render(params, url.searchParams) : Iris.notFound('Страница не найдена');
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return;
      node = h('section', { class: 'empty load-error' }, h('h1', {}, 'Не удалось открыть страницу'), h('p', {}, e.message || String(e)),
        h('p', {}, h('button', { class: 'btn', type: 'button', onclick: () => render() }, 'Повторить')));
    }
    if (token !== navToken) return;
    const screen = $('#screen');
    screen.replaceChildren(node);
    const h1 = screen.querySelector('h1');
    document.title = h1 ? `${h1.textContent} · Iris` : 'Iris';
    window.scrollTo(0, 0);
    if (h1) { h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); }   // screen readers announce the new screen
  }

  document.addEventListener('click', e => {
    const a = e.target.closest('a[data-link]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || a.target) return;
    e.preventDefault();
    Iris.go(a.getAttribute('href'));
  });
  window.addEventListener('popstate', async () => {
    const wanted = location.pathname + location.search;
    if (document.querySelector('dialog[open]')) { history.pushState({}, '', current); return; }
    if (guard) {
      history.pushState({}, '', current);
      if (!(await mayLeave())) return;
      history.pushState({}, '', wanted);
    }
    render();
  });

  /* ---------- shell ---------- */
  const ICONS = {
    patients: 'M16 19v-1a4 4 0 0 0-8 0v1M12 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7',
    new: 'M12 5v14M5 12h14',
    settings: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4',
  };
  const icon = d => Iris.svg('svg', { viewBox: '0 0 24 24', width: 18, height: 18, 'aria-hidden': 'true', fill: 'none',
    stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round' }, Iris.svg('path', { d }));

  function renderShell(open) {
    const side = $('#side');
    side.hidden = open;
    if (open) { side.replaceChildren(); return; }
    const path = location.pathname;
    const item = (href, label, key) => h('li', {}, Iris.link(href,
      { class: 'side-link', 'aria-current': path === href || path.startsWith(href + '/') ? 'page' : null },
      icon(ICONS[key]), h('span', {}, label)));
    const u = Iris.user || {}, st = Iris.status;
    const place = [u.settings?.specialty, u.settings?.clinic].filter(Boolean).join(' · ');
    side.replaceChildren(
      Iris.link('/patients', { class: 'brand' },
        Iris.svg('svg', { viewBox: '0 0 26 26', width: 24, height: 24, 'aria-hidden': 'true' },
          Iris.svg('circle', { cx: 13, cy: 13, r: 11.5, fill: 'none', stroke: 'currentColor', 'stroke-width': 3 }),
          Iris.svg('circle', { cx: 13, cy: 13, r: 4.5, fill: '#14201E' })),
        h('span', {}, 'Iris')),
      h('ul', { class: 'side-list' },
        item('/patients', 'Пациенты', 'patients'), item('/new', 'Новый снимок', 'new'), item('/settings', 'Настройки', 'settings')),
      h('div', { class: 'side-foot' },
        h('div', { class: 'who' }, h('b', {}, u.display_name || ''), place ? h('span', {}, place) : null),
        st ? h('div', { class: 'model-state' },
          `${st.diagnostic_models} ${Iris.plural(st.diagnostic_models, ['модель', 'модели', 'моделей'])} · ${st.device}`) : null,
        h('button', { type: 'button', class: 'side-out', onclick: logout }, 'Выйти')));
  }
  Iris.renderShell = () => renderShell(false);

  async function logout() {
    if (!(await mayLeave())) return;
    try { await Iris.api('/api/logout', { method: 'POST' }); } catch (e) { /* signed out locally anyway */ }
    Iris.user = null;
    Iris.go('/login', { replace: true });
  }

  /* ---------- session ---------- */
  Iris.signedIn = async user => {
    Iris.user = user;
    if (user && user.mode !== 'doctor') {
      Iris.user = (await Iris.api('/api/settings', { method: 'POST', body: { cabinet_mode: 'doctor' } })).user;
    }
    loadStatus();
  };
  function loadStatus() {
    Iris.api('/api/status').then(st => {
      Iris.status = st;
      if (Iris.user && !$('#side').hidden) renderShell(false);
    }).catch(() => {});
  }

  // Retry only hides the banner; it re-opens the screen only when the screen itself failed to load,
  // so text typed into a review is never thrown away.
  $('#banner-retry').addEventListener('click', async () => {
    try { await Iris.api('/api/status'); } catch (e) { return; }
    if (!Iris.user) {
      try { const me = await Iris.api('/api/me'); if (me.user) await Iris.signedIn(me.user); } catch (e) { return; }
      offline = false;
      render();
    } else if ($('#screen .load-error')) render();
  });

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      const me = await Iris.api('/api/me');
      if (me.user) await Iris.signedIn(me.user);
    } catch (e) { offline = e.status === 0; }
    render();
  });
})();
