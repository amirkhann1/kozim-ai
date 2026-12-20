const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, openBrowser, signIn, SEED } = require('./helpers');

let s, b;
before(async () => { s = await startServer(); b = await openBrowser(); });
after(async () => { await b.browser.close(); await s.stop(); });
beforeEach(async () => {
  await fetch(s.url + '/__test/reset', { method: 'POST' });
  await b.context.clearCookies();
  await signIn(b.page, s.url);
});

async function openNewest(page, code) {
  const id = await page.evaluate(async c =>
    (await (await fetch('/api/studies')).json()).studies.find(st => st.patient_label === c).id, code);
  await page.goto(`${s.url}/studies/${id}`);
  await page.locator('.finding').first().waitFor();
  return id;
}
const detected = (page, i) => page.locator('.finding.is-detected').nth(i);
const signBtn = page => page.getByRole('button', { name: 'Подписать', exact: true });
const conclusion = page => page.getByLabel('Заключение');
const studyStatus = (page, id) => page.evaluate(async sid =>
  (await (await fetch(`/api/studies/${sid}`)).json()).study.status, id);

async function confirmAll(page) {
  await detected(page, 0).getByRole('button', { name: 'Подтверждаю' }).click();
  await detected(page, 1).getByRole('button', { name: 'Не согласен' }).click();
}

test('sign stays disabled until detected findings have verdicts and conclusion is filled', async () => {
  const { page } = b;
  await openNewest(page, 'P-0001');
  assert.equal(await signBtn(page).isDisabled(), true);
  await page.getByText('Осталось: решение по 2 находкам, заключение').waitFor();
  await confirmAll(page);
  assert.equal(await signBtn(page).isDisabled(), true);
  await page.getByText('Осталось: заключение').waitFor();
  await conclusion(page).fill('Непролиферативная ДР, прогрессирует.');
  assert.equal(await signBtn(page).isDisabled(), false);
});

test('draft save keeps verdicts after reload', async () => {
  const { page } = b;
  const id = await openNewest(page, 'P-0001');
  await confirmAll(page);
  await page.getByLabel('Рекомендация').fill('Контроль через 3 месяца');
  await page.getByRole('button', { name: 'Сохранить черновик' }).click();
  await page.locator('.study-badges', { hasText: 'Черновик' }).waitFor();
  assert.equal(await studyStatus(page, id), 'draft');
  await page.reload();
  await page.locator('.finding').first().waitFor();
  assert.equal(await detected(page, 0).getByRole('button', { name: 'Подтверждаю' }).getAttribute('aria-pressed'), 'true');
  assert.equal(await detected(page, 1).getByRole('button', { name: 'Не согласен' }).getAttribute('aria-pressed'), 'true');
  assert.equal(await page.getByLabel('Рекомендация').inputValue(), 'Контроль через 3 месяца');
});

test('signing locks the review and shows signer and PDF link', async () => {
  const { page } = b;
  const id = await openNewest(page, 'P-0001');
  await confirmAll(page);
  await conclusion(page).fill('Заключение врача');
  await signBtn(page).click();
  await page.getByText(new RegExp(`Подписано .* · ${SEED.name}`)).waitFor();
  assert.equal(await studyStatus(page, id), 'reviewed');
  const pdf = page.getByRole('link', { name: 'Открыть PDF' });
  assert.equal(await pdf.getAttribute('href'), `/report/${id}?print=1`);
  assert.equal(await detected(page, 0).getByRole('button', { name: 'Подтверждаю' }).isDisabled(), true);
  assert.equal(await conclusion(page).getAttribute('readonly'), '');
});

test('edit after signing returns to draft on next save', async () => {
  const { page } = b;
  const id = await openNewest(page, 'P-0001');
  await confirmAll(page);
  await conclusion(page).fill('Первое заключение');
  await signBtn(page).click();
  await page.getByRole('button', { name: 'Изменить' }).click();
  await conclusion(page).fill('Исправленное заключение');
  await page.getByRole('button', { name: 'Сохранить черновик' }).click();
  await page.locator('.study-badges', { hasText: 'Черновик' }).waitFor();
  assert.equal(await studyStatus(page, id), 'draft');
});

test('leaving with unsaved changes asks first', async () => {
  const { page } = b;
  const id = await openNewest(page, 'P-0001');
  await conclusion(page).fill('Не сохранено');
  const nav = page.getByRole('navigation', { name: 'Основное меню' });
  await nav.getByRole('link', { name: 'Пациенты' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByText('Есть несохранённые изменения. Уйти без сохранения?').waitFor();
  await dlg.getByRole('button', { name: 'Остаться' }).click();
  assert.equal(page.url(), `${s.url}/studies/${id}`);
  assert.equal(await conclusion(page).inputValue(), 'Не сохранено');
  await nav.getByRole('link', { name: 'Пациенты' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Уйти' }).click();
  await page.waitForURL(s.url + '/patients');
});

test('delete study returns to the patient card', async () => {
  const { page } = b;
  const id = await openNewest(page, 'P-0001');
  await page.getByRole('button', { name: 'Удалить исследование' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Удалить' }).click();
  await page.waitForURL(s.url + '/patients/P-0001');
  const ids = await page.evaluate(async () => (await (await fetch('/api/studies')).json()).studies.map(st => st.id));
  assert.ok(!ids.includes(id));
});

test('browser Back while the delete dialog is open does not turn it into a delete', async () => {
  const { page } = b;
  await page.goto(s.url + '/patients/P-0001');
  await page.locator('.studies-table tbody tr').first().click();   // in-app navigation, as a doctor does
  await page.locator('.finding').first().waitFor();
  const id = page.url().split('/').pop();
  await conclusion(page).fill('Не сохранено');
  await page.getByRole('button', { name: 'Удалить исследование' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByText(/Удалить исследование от/).waitFor();
  await page.goBack();
  await page.waitForTimeout(300);
  assert.match(await dlg.textContent(), /Удалить исследование от/);
  await dlg.getByRole('button', { name: 'Отмена' }).click();
  assert.equal(await studyStatus(page, id), 'ai');
  assert.equal(page.url(), `${s.url}/studies/${id}`);
});

test('banner retry keeps unsaved review text', async () => {
  const { page } = b;
  const id = await openNewest(page, 'P-0001');
  await conclusion(page).fill('Набрано до обрыва связи');
  await page.route('**/api/**', r => r.abort());
  await page.getByRole('button', { name: 'Сохранить черновик' }).click();
  await page.locator('#banner').getByText('Нет связи с сервером Iris').waitFor();
  await page.unroute('**/api/**');
  await page.locator('#banner').getByRole('button', { name: 'Повторить' }).click();
  await page.locator('#banner').waitFor({ state: 'hidden' });
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
  assert.equal(await conclusion(page).inputValue(), 'Набрано до обрыва связи');
  assert.equal(page.url(), `${s.url}/studies/${id}`);
});
