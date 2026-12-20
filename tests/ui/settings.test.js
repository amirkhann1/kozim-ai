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
  await b.page.goto(s.url + '/settings');
  await b.page.getByRole('heading', { name: 'Настройки' }).waitFor();
});

const loginStatus = async password => (await fetch(s.url + '/api/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: SEED.email, password }),
})).status;

test('saving name, clinic and specialty updates the sidebar and keeps other profile fields', async () => {
  const { page } = b;
  assert.equal(await page.getByLabel('Имя и фамилия').inputValue(), SEED.name);
  await page.getByLabel('Имя и фамилия').fill('Айгерим Сапарова-Ли');
  await page.getByLabel('Специальность').fill('Офтальмолог-ретинолог');
  await page.getByLabel('Клиника').fill('Sono8 Clinic, Астана');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  const nav = page.getByRole('navigation', { name: 'Основное меню' });
  await nav.getByText('Айгерим Сапарова-Ли').waitFor();
  await nav.getByText('Офтальмолог-ретинолог · Sono8 Clinic, Астана').waitFor();
  const me = await page.evaluate(async () => (await (await fetch('/api/me')).json()).user);
  assert.equal(me.city, 'Астана');
  assert.equal(me.settings.clinic, 'Sono8 Clinic, Астана');
});

test('password change signs out and the new password works', async () => {
  const { page } = b;
  await page.getByLabel('Текущий пароль').fill(SEED.password);
  await page.getByLabel('Новый пароль', { exact: true }).fill('new-pass-12345');
  await page.getByLabel('Повторите новый пароль').fill('new-pass-12345');
  await page.getByRole('button', { name: 'Изменить пароль' }).click();
  await page.waitForURL(s.url + '/login');
  await page.getByText('Пароль изменён. Войдите с новым паролем.').waitFor();
  assert.equal(await loginStatus('new-pass-12345'), 200);
});

test('mismatched new passwords are caught before sending', async () => {
  const { page } = b;
  await page.getByLabel('Текущий пароль').fill(SEED.password);
  await page.getByLabel('Новый пароль', { exact: true }).fill('new-pass-12345');
  await page.getByLabel('Повторите новый пароль').fill('new-pass-99999');
  await page.getByRole('button', { name: 'Изменить пароль' }).click();
  await page.getByText('Пароли не совпадают').waitFor();
  assert.equal(await loginStatus(SEED.password), 200);
});

test('account deletion needs e-mail, password and УДАЛИТЬ', async () => {
  const { page } = b;
  await page.getByLabel('Почта аккаунта').fill(SEED.email);
  await page.getByLabel('Пароль аккаунта').fill(SEED.password);
  await page.getByLabel('Слово для подтверждения').fill('удаляю');
  await page.getByRole('button', { name: 'Удалить аккаунт' }).click();
  await page.getByText('Введите слово УДАЛИТЬ для подтверждения').waitFor();
  await page.getByLabel('Слово для подтверждения').fill('УДАЛИТЬ');
  await page.getByRole('button', { name: 'Удалить аккаунт' }).click();
  await page.waitForURL(s.url + '/register');
  assert.equal(await loginStatus(SEED.password), 400);
});
