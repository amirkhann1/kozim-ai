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
  await b.page.locator('tbody tr').first().waitFor();
});

const codes = page => page.locator('tbody tr td:first-child').allTextContents();

test('list shows seed patients newest study first with waiting count', async () => {
  const { page } = b;
  assert.deepEqual(await codes(page), ['P-0004', 'P-0002', 'P-0001', 'P-0003']);
  await page.getByText('3 ждут проверки').waitFor();
  const row = page.locator('tbody tr', { hasText: 'P-0002' });
  assert.match(await row.textContent(), /Гульнара Ахметова/);
  assert.match(await row.textContent(), /Срочно/);
  assert.match(await row.textContent(), /Ждёт проверки/);
});

test('search by name and by code narrows the table', async () => {
  const { page } = b;
  const search = page.getByLabel('Поиск по коду или ФИО');
  await search.fill('ахмет');
  assert.deepEqual(await codes(page), ['P-0002']);
  await search.fill('p-0003');
  assert.deepEqual(await codes(page), ['P-0003']);
  await search.fill('');
  assert.equal((await codes(page)).length, 4);
});

test('waiting filter keeps only patients with pending studies', async () => {
  const { page } = b;
  await page.getByLabel('Только ждущие проверки').check();
  assert.deepEqual(await codes(page), ['P-0002', 'P-0001', 'P-0003']);
});

test('new patient: code prefilled as next number, saved and listed', async () => {
  const { page } = b;
  await page.getByRole('button', { name: 'Новый пациент' }).click();
  const dlg = page.getByRole('dialog');
  assert.equal(await dlg.getByLabel('Код пациента').inputValue(), 'P-0005');
  await dlg.getByLabel('ФИО').fill('Асель Нурланова');
  await dlg.getByLabel('Дата рождения').fill('1970-05-04');
  await dlg.getByLabel('Диабет').check();
  await dlg.getByRole('button', { name: 'Сохранить' }).click();
  await page.locator('tbody tr', { hasText: 'P-0005' }).waitFor();
  assert.match(await page.locator('tbody tr', { hasText: 'P-0005' }).textContent(), /Асель Нурланова/);
});

test('duplicate code shows the server message', async () => {
  const { page } = b;
  await page.getByRole('button', { name: 'Новый пациент' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Код пациента').fill('P-0001');
  await dlg.getByRole('button', { name: 'Сохранить' }).click();
  await dlg.getByText('Пациент с таким кодом уже есть').waitFor();
});

test('markup in a patient name is shown as text', async () => {
  const { page } = b;
  const name = '<img src=x onerror="window.__x=1"> & "Ким"';
  await page.getByRole('button', { name: 'Новый пациент' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('ФИО').fill(name);
  await dlg.getByRole('button', { name: 'Сохранить' }).click();
  const cell = page.locator('tbody tr', { hasText: 'P-0005' }).locator('td').nth(1);
  await cell.waitFor();
  assert.equal(await cell.textContent(), name);
  assert.equal(await page.evaluate(() => window.__x), undefined);
});

test('row opens the patient card', async () => {
  const { page } = b;
  await page.locator('tbody tr', { hasText: 'P-0001' }).locator('td').nth(3).click();
  await page.waitForURL(s.url + '/patients/P-0001');
});

test('list column is called "Итог модели"', async () => {
  const { page } = b;
  await page.getByRole('columnheader', { name: 'Итог модели' }).waitFor();
});
