const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, openBrowser, signIn, SEED } = require('./helpers');

let s, b;
before(async () => { s = await startServer(); b = await openBrowser(); });
after(async () => { await b.browser.close(); await s.stop(); });
beforeEach(async () => {
  await fetch(s.url + '/__test/reset', { method: 'POST' });
  await b.context.clearCookies();
});

test('signed out visit to /patients lands on /login', async () => {
  const { page } = b;
  await page.goto(s.url + '/patients');
  await page.waitForURL(s.url + '/login');
  assert.equal(await page.getByRole('heading', { level: 1 }).textContent(), 'Вход');
});

test('wrong password shows the server message', async () => {
  const { page } = b;
  await page.goto(s.url + '/login');
  await page.getByLabel('Электронная почта').fill(SEED.email);
  await page.getByLabel('Пароль', { exact: true }).fill('wrong-password-1');
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByText('Неверная почта или пароль').waitFor();
});

test('sign in shows sidebar with doctor name and model status', async () => {
  const { page } = b;
  await signIn(page, s.url);
  const nav = page.getByRole('navigation', { name: 'Основное меню' });
  await nav.getByText(SEED.name).waitFor();
  await nav.getByText('8 моделей').waitFor();
});

test('register creates a doctor account', async () => {
  const { page } = b;
  await page.goto(s.url + '/register');
  await page.getByLabel('Имя и фамилия').fill('Тест Врач');
  await page.getByLabel('Электронная почта').fill('new@example.com');
  await page.getByLabel('Пароль', { exact: true }).fill('long-password-1');
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  await page.waitForURL(s.url + '/patients');
  const mode = await page.evaluate(async () => (await (await fetch('/api/me')).json()).user.mode);
  assert.equal(mode, 'doctor');
});

test('expired session sends the doctor to login with a notice', async () => {
  const { page } = b;
  await signIn(page, s.url);
  await fetch(s.url + '/__test/expire', { method: 'POST' });
  await page.evaluate(() => window.Iris.api('/api/patients').catch(() => null));
  await page.waitForURL(s.url + '/login');
  await page.getByText('Сессия закончилась, войдите снова').waitFor();
});

test('closed server shows the connection banner', async () => {
  const own = await startServer();
  const { page } = b;
  try {
    await signIn(page, own.url);
    await own.stop();
    await page.evaluate(() => window.Iris.api('/api/status').catch(() => null));
    const banner = page.locator('#banner');
    await banner.getByText('Нет связи с сервером Iris').waitFor();
    await banner.getByRole('button', { name: 'Повторить' }).waitFor();
  } finally { await own.stop(); }
});

test('unknown path shows not found with a link to patients', async () => {
  const { page } = b;
  await signIn(page, s.url);
  await page.goto(s.url + '/no-such-page');
  await page.getByText('Страница не найдена').waitFor();
  await page.getByRole('link', { name: 'К пациентам' }).click();
  await page.waitForURL(s.url + '/patients');
});
