const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, openBrowser, signIn } = require('./helpers');

let s, b;
before(async () => { s = await startServer(); b = await openBrowser(); });
after(async () => { await b.browser.close(); await s.stop(); });
beforeEach(async () => {
  await fetch(s.url + '/__test/reset', { method: 'POST' });
  await b.context.clearCookies();
  await signIn(b.page, s.url);
});

test('card shows details and studies newest first', async () => {
  const { page } = b;
  await page.goto(s.url + '/patients/P-0001');
  assert.match(await page.getByRole('heading', { level: 1 }).textContent(), /Ержан Касымов/);
  const details = page.locator('.patient-details');
  assert.match(await details.textContent(), /P-0001/);
  assert.match(await details.textContent(), /Диабет/);
  const dates = await page.locator('.studies-table tbody tr td:first-child').allTextContents();
  assert.deepEqual(dates, ['18.12.2026', '10.11.2026']);
  await page.locator('.studies-table tbody tr').first().click();
  await page.waitForURL(/\/studies\/[0-9a-f]+$/);
});

test('edit renames code and updates the address', async () => {
  const { page } = b;
  await page.goto(s.url + '/patients/P-0002');
  await page.getByRole('button', { name: 'Изменить' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Код пациента').fill('P-0102');
  await dlg.getByRole('button', { name: 'Сохранить' }).click();
  await page.waitForURL(s.url + '/patients/P-0102');
  await page.locator('.patient-details', { hasText: 'P-0102' }).waitFor();
});

test('delete asks with study count and removes the patient', async () => {
  const { page } = b;
  await page.goto(s.url + '/patients/P-0001');
  await page.getByRole('button', { name: 'Удалить пациента' }).click();
  const dlg = page.getByRole('dialog');
  assert.match(await dlg.textContent(), /Удалить пациента P-0001 и 2 исследования\? Это нельзя отменить\./);
  await dlg.getByRole('button', { name: 'Удалить' }).click();
  await page.waitForURL(s.url + '/patients');
  await page.locator('tbody tr').first().waitFor();
  assert.ok(!(await page.locator('tbody tr td:first-child').allTextContents()).includes('P-0001'));
});

test('trends chart drawn for patient with two studies', async () => {
  const { page } = b;
  await page.goto(s.url + '/patients/P-0001');
  await page.locator('.trends svg path').first().waitFor();
  assert.ok(await page.locator('.trends svg path').count() >= 1);
});

test('trends explain they need a second study', async () => {
  const { page } = b;
  await page.goto(s.url + '/patients/P-0002');
  await page.getByText('Динамика появится после второго снимка').waitFor();
});

test('unknown patient code shows not found', async () => {
  const { page } = b;
  await page.goto(s.url + '/patients/P-9999');
  await page.getByText('Пациент не найден').waitFor();
  await page.getByRole('link', { name: 'К пациентам' }).waitFor();
});

test('studies beyond the newest 200 still show on their patient card', async () => {
  const { page } = b;
  await fetch(s.url + '/__test/bulk', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: 'P-0050', n: 205 }) });
  await page.goto(s.url + '/patients/P-0003');
  await page.locator('.studies-table tbody tr').first().waitFor();
  assert.equal(await page.locator('.studies-table tbody tr').count(), 1);
});

test('trends follow the photo date, not the upload order', async () => {
  const { page } = b;
  // an archive photo from 01.10.2026 uploaded today
  await page.evaluate(async png => {
    await fetch('/api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      patient_label: 'P-0001', eye_side: 'right', study_type: 'auto', study_date: '2026-10-01',
      images: { image: { filename: 'old.png', data: png } } }) });
  }, 'data:image/png;base64,' + require('./helpers').pngBytes().toString('base64'));
  await page.goto(s.url + '/patients/P-0001');
  const row = page.locator('.trend-table tbody tr', { hasText: /^Диабетическая ретинопатия/ });
  await row.waitFor();
  assert.match(await row.textContent(), /\+19 п\./);
  assert.match(await row.locator('svg').getAttribute('aria-label'), /^01\.10\.2026/);
});
