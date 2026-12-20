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

// newest study of a patient (index 0) or an older one
const studyId = (page, code, index = 0) => page.evaluate(async ([c, i]) =>
  (await (await fetch('/api/studies')).json()).studies.filter(st => st.patient_label === c)[i].id, [code, index]);

async function openStudy(page, code, index = 0) {
  const id = await studyId(page, code, index);
  await page.goto(`${s.url}/studies/${id}`);
  await page.locator('.finding').first().waitFor();
  return id;
}

test('study shows header, summary and 8 findings with detected ones highlighted', async () => {
  const { page } = b;
  await openStudy(page, 'P-0001');
  assert.match(await page.getByRole('heading', { level: 1 }).textContent(), /P-0001 · Ержан Касымов/);
  const head = await page.locator('.study-head').textContent();
  assert.match(head, /Правый \(OD\)/);
  assert.match(head, /18\.12\.2026/);
  assert.match(head, /качество 82\/100/);
  await page.getByText('Найдены признаки, нужна консультация офтальмолога').waitFor();
  assert.equal(await page.locator('.finding').count(), 8);
  assert.equal(await page.locator('.finding.is-detected').count(), 2);
  const first = await page.locator('.finding').first().textContent();
  assert.match(first, /71%/);
  assert.match(first, /порог 35%/);
});

test('heatmap toggle draws coloured pixels over the photo', async () => {
  const { page } = b;
  await openStudy(page, 'P-0001');
  const canvas = page.locator('.study-image canvas');
  const pixel = () => canvas.evaluate(c => {
    const x = Math.round(c.width * 0.70), y = Math.round(c.height * 0.40);
    return Array.from(c.getContext('2d').getImageData(x, y, 1, 1).data);
  });
  await page.waitForFunction(() => document.querySelector('.study-image canvas')?.dataset.ready === 'image');
  const before = await pixel();
  await page.getByRole('button', { name: 'Карта внимания' }).click();
  await page.waitForFunction(() => document.querySelector('.study-image canvas')?.dataset.ready === 'heat');
  const after = await pixel();
  assert.ok(after.some((v, i) => Math.abs(v - before[i]) > 20), `pixel did not change: ${before} -> ${after}`);
  assert.ok(after[0] > after[2], `expected warm colour, got ${after}`);
  await page.getByLabel('Карта для').waitFor();
  await page.getByLabel('Прозрачность карты').waitFor();
});

test('changes since previous study are shown', async () => {
  const { page } = b;
  await openStudy(page, 'P-0001');
  const dr = page.locator('.finding', { hasText: /^Диабетическая ретинопатия/ });
  assert.match(await dr.textContent(), /\+19 п\./);
});

test('uncertain finding is labelled', async () => {
  const { page } = b;
  await openStudy(page, 'P-0004');
  const amd = page.locator('.finding', { hasText: 'Возрастная макулярная дегенерация' });
  assert.match(await amd.textContent(), /неуверенно/);
});

test('missing study shows not found', async () => {
  const { page } = b;
  await page.goto(s.url + '/studies/0000000000000000');
  await page.getByText('Исследование не найдено').waitFor();
  await page.getByRole('link', { name: 'К пациентам' }).waitFor();
});

test('a study without findings is labelled as model output, not "Норма"', async () => {
  const { page } = b;
  await openStudy(page, 'P-0004', 1);
  const badges = await page.locator('.study-badges').textContent();
  assert.match(badges, /Без находок модели/);
  assert.doesNotMatch(badges, /Норма/);
});
