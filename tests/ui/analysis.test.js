const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, openBrowser, signIn, pngBytes } = require('./helpers');

let s, b;
before(async () => { s = await startServer(); b = await openBrowser(); });
after(async () => { await b.browser.close(); await s.stop(); });
beforeEach(async () => {
  await fetch(s.url + '/__test/reset', { method: 'POST' });
  await b.context.clearCookies();
  await signIn(b.page, s.url);
});

const file = name => ({ name, mimeType: 'image/png', buffer: pngBytes() });
const analyzeCount = async () => (await (await fetch(s.url + '/__test/count')).json()).analyze;

async function fillForm(page, patient, filename) {
  await page.goto(s.url + '/new');
  await page.getByLabel('Пациент').fill(patient);
  await page.getByLabel('Правый (OD)').check();
  await page.getByLabel('Файл снимка').setInputFiles(file(filename));
}

test('analyse button waits for a patient and a file', async () => {
  const { page } = b;
  await page.goto(s.url + '/new');
  const go = page.getByRole('button', { name: 'Анализировать' });
  assert.equal(await go.isDisabled(), true);
  await page.getByLabel('Пациент').fill('P-0001');
  assert.equal(await go.isDisabled(), true);
  await page.getByLabel('Файл снимка').setInputFiles(file('eye.png'));
  assert.equal(await go.isDisabled(), false);
});

test('analysing a photo opens the new study', async () => {
  const { page } = b;
  await fillForm(page, 'P-0001', 'eye.png');
  await page.getByRole('button', { name: 'Анализировать' }).click();
  await page.waitForURL(/\/studies\/[0-9a-f]{16}$/);
});

test('a new patient code is created by the analysis', async () => {
  const { page } = b;
  await fillForm(page, 'P-0042', 'eye.png');
  await page.getByRole('button', { name: 'Анализировать' }).click();
  await page.waitForURL(/\/studies\//);
  await page.goto(s.url + '/patients');
  await page.locator('tbody tr', { hasText: 'P-0042' }).waitFor();
});

test('not-eye photo can be forced after the warning', async () => {
  const { page } = b;
  await fillForm(page, 'P-0001', 'not-eye.png');
  await page.getByRole('button', { name: 'Анализировать' }).click();
  await page.getByText('Iris анализирует только снимки глазного дна').waitFor();
  await page.getByRole('button', { name: 'Всё равно анализировать' }).click();
  await page.waitForURL(/\/studies\//);
});

test('button is disabled while the request runs', async () => {
  const { page } = b;
  await fillForm(page, 'P-0001', 'eye.png');
  await page.getByRole('button', { name: 'Анализировать' }).dblclick();
  await page.waitForURL(/\/studies\//);
  assert.equal(await analyzeCount(), 1);
});

test('?patient= preselects the patient', async () => {
  const { page } = b;
  await page.goto(s.url + '/new?patient=P-0003');
  assert.equal(await page.getByLabel('Пациент').inputValue(), 'P-0003');
});

test('location is remembered for the next analysis', async () => {
  const { page } = b;
  await fillForm(page, 'P-0001', 'eye.png');
  await page.getByLabel('Где сделан снимок').fill('ФАП Коктал');
  await page.getByRole('button', { name: 'Анализировать' }).click();
  await page.waitForURL(/\/studies\//);
  await page.goto(s.url + '/new');
  assert.equal(await page.getByLabel('Где сделан снимок').inputValue(), 'ФАП Коктал');
});

test('leaving during an analysis asks first and does not pull the doctor back', async () => {
  const { page } = b;
  await fillForm(page, 'P-0001', 'eye.png');
  await page.route('**/api/analyze', async r => { await new Promise(res => setTimeout(res, 1500)); await r.continue(); });
  await page.getByRole('button', { name: 'Анализировать' }).click();
  await page.getByRole('navigation', { name: 'Основное меню' }).getByRole('link', { name: 'Пациенты' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByText(/Анализ ещё идёт/).waitFor();
  await dlg.getByRole('button', { name: 'Уйти' }).click();
  await page.waitForURL(s.url + '/patients');
  await page.getByText('Анализ готов').waitFor({ timeout: 6000 });
  assert.equal(page.url(), s.url + '/patients');
  await page.unroute('**/api/analyze');
});
