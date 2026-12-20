const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, openBrowser, signIn } = require('./helpers');

let s;
before(async () => { s = await startServer(); });
after(async () => { await s.stop(); });

async function screens(page) {
  const id = await page.evaluate(async () => (await (await fetch('/api/studies')).json()).studies[0].id);
  return ['/patients', '/patients/P-0001', '/new', `/studies/${id}`, '/settings'];
}

test('no screen widens a 390 px phone', async () => {
  const b = await openBrowser({ width: 390, height: 844 });
  try {
    await signIn(b.page, s.url);
    for (const path of await screens(b.page)) {
      await b.page.goto(s.url + path);
      await b.page.locator('#screen h1').waitFor();
      await b.page.waitForLoadState('networkidle');
      const width = await b.page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(width <= 390, `${path} is ${width}px wide`);
    }
  } finally { await b.browser.close(); }
});

test('old files are gone and nothing references them', async () => {
  for (const old of ['/design.js', '/design.css', '/doctor.js', '/doctor.css']) {
    const text = await (await fetch(s.url + old)).text();
    assert.match(text, /<main id="screen"/, `${old} should fall back to the app shell`);
  }
  const html = await (await fetch(s.url + '/')).text();
  assert.doesNotMatch(html, /design\.(css|js)|doctor\.(css|js)/);
});

test('no request leaves 127.0.0.1', async () => {
  const b = await openBrowser();
  const outside = [];
  b.page.on('request', r => {
    const u = r.url();
    if (!u.startsWith(s.url) && !u.startsWith('data:') && !u.startsWith('blob:')) outside.push(u);
  });
  try {
    await signIn(b.page, s.url);
    for (const path of await screens(b.page)) {
      await b.page.goto(s.url + path);
      await b.page.locator('#screen h1').waitFor();
      await b.page.waitForLoadState('networkidle');
    }
    assert.deepEqual(outside, []);
  } finally { await b.browser.close(); }
});
