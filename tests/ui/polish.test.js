// The 7 small items left after the final review.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, openBrowser, signIn, pngDataUrl } = require('./helpers');

let s, b;
before(async () => { s = await startServer(); b = await openBrowser(); });
after(async () => { await b.browser.close(); await s.stop(); });
beforeEach(async () => {
  await fetch(s.url + '/__test/reset', { method: 'POST' });
  await b.context.clearCookies();
  await b.page.evaluate(() => { try { sessionStorage.clear(); } catch (e) { /* first page */ } }).catch(() => {});
  await signIn(b.page, s.url);
});

const newestId = (page, code) => page.evaluate(async c =>
  (await (await fetch('/api/studies')).json()).studies.find(st => st.patient_label === c).id, code);
const analyze = (page, body) => page.evaluate(async ([bd, png]) => (await (await fetch('/api/analyze', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ study_type: 'auto', eye_side: 'right', ...bd, images: { image: { filename: bd.filename || 'eye.png', data: png } } }),
})).json()), [body, pngDataUrl()]);

test('controls on the study screen are at least 44 px tall', async () => {
  const { page } = b;
  await page.goto(`${s.url}/studies/${await newestId(page, 'P-0001')}`);
  await page.locator('.finding').first().waitFor();
  const small = await page.evaluate(() => [...document.querySelectorAll('button, a.btn, .side-link, select, input:not([type=hidden])')]
    .filter(el => el.offsetParent !== null && !el.closest('dialog'))
    .map(el => [el.textContent.trim().slice(0, 30) || el.id || el.className, Math.round(el.getBoundingClientRect().height)])
    .filter(([, hgt]) => hgt < 44));
  assert.deepEqual(small, []);
});

test('focus moves to the new screen heading after navigation', async () => {
  const { page } = b;
  await page.getByRole('navigation', { name: 'Основное меню' }).getByRole('link', { name: 'Новый снимок' }).click();
  await page.waitForURL(s.url + '/new');
  await page.waitForFunction(() => document.activeElement?.tagName === 'H1');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Новый снимок');
});

test('a forced run is marked unreliable on the study and before signing', async () => {
  const { page } = b;
  const res = await analyze(page, { patient_label: 'P-0001', filename: 'not-eye.png', force_gate: true });
  await page.goto(`${s.url}/studies/${res.study.id}`);
  await page.locator('.finding').first().waitFor();
  await page.locator('.summary-unclear', { hasText: 'Результат ненадёжен' }).waitFor();
  await page.locator('.review .notice', { hasText: 'Модель не уверена, что это снимок глазного дна' }).waitFor();
});

test('opening Iris while the server is down keeps the address and recovers on retry', async () => {
  const { page } = b;
  await page.route('**/api/**', r => r.abort());
  await page.goto(s.url + '/patients/P-0001');
  await page.locator('#banner').getByText('Нет связи с сервером Iris').waitFor();
  assert.equal(page.url(), s.url + '/patients/P-0001');
  await page.unroute('**/api/**');
  await page.locator('#banner').getByRole('button', { name: 'Повторить' }).click();
  await page.locator('.patient-details', { hasText: 'P-0001' }).waitFor();
});

test('trend heading names the eye properly', async () => {
  const { page } = b;
  await page.goto(s.url + '/patients/P-0001');
  await page.locator('.trend-group h3').waitFor();
  assert.equal(await page.locator('.trend-group h3').textContent(), 'Цветное глазное дно, правый глаз (OD) · 2 снимка');
});

test('text typed before the session ended comes back after signing in again', async () => {
  const { page } = b;
  const id = await newestId(page, 'P-0001');
  await page.goto(`${s.url}/studies/${id}`);
  await page.locator('.finding').first().waitFor();
  await page.getByLabel('Заключение').fill('Набрано до конца сессии');
  await fetch(s.url + '/__test/expire', { method: 'POST' });
  await page.getByRole('button', { name: 'Сохранить черновик' }).click();
  await page.waitForURL(s.url + '/login');
  await signIn(page, s.url);
  await page.goto(`${s.url}/studies/${id}`);
  await page.locator('.finding').first().waitFor();
  assert.equal(await page.getByLabel('Заключение').inputValue(), 'Набрано до конца сессии');
  await page.getByText('Восстановлен несохранённый текст').waitFor();
});

test('"Последний снимок" shows the newest photo date, not the upload date', async () => {
  const { page } = b;
  await analyze(page, { patient_label: 'P-0002', study_date: '2026-10-01', eye_side: 'left' });
  await page.goto(s.url + '/patients');
  const row = page.locator('tbody tr', { hasText: 'P-0002' });
  await row.waitFor();
  assert.match(await row.textContent(), /19\.12\.2026/);
});
