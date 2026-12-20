// Test helpers: start the Iris stand-in server, open a browser, sign in, make a PNG.
const { spawn } = require('child_process');
const net = require('net');
const path = require('path');
const zlib = require('zlib');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const SEED = { email: 'doctor@example.com', password: 'iris-test-pass', name: 'Айгерим Сапарова' };

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function startServer() {
  const port = await freePort();
  const proc = spawn('python3', ['-I', path.join(ROOT, 'tools', 'mock_server.py'), '--port', String(port),
    '--site', path.join(ROOT, 'site_classic')], { stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '';
  proc.stderr.on('data', d => { err += d; });
  const url = `http://127.0.0.1:${port}`;
  const stop = () => new Promise(resolve => {
    if (proc.exitCode !== null || proc.signalCode !== null) return resolve();
    proc.once('exit', () => resolve());
    proc.kill();
  });
  for (let i = 0; i < 100; i++) {
    if (proc.exitCode !== null) throw new Error(`stand-in server exited: ${err}`);
    try {
      const res = await fetch(url + '/api/status');
      if (res.ok) return { url, port, stop };
    } catch (e) { /* not up yet */ }
    await new Promise(r => setTimeout(r, 100));
  }
  await stop();
  throw new Error(`stand-in server did not start: ${err}`);
}

async function openBrowser(viewport = { width: 1280, height: 800 }) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport });
  context.setDefaultTimeout(5000);
  const page = await context.newPage();
  return { browser, context, page };
}

async function signIn(page, url) {
  await page.goto(url + '/login');
  await page.getByLabel('Электронная почта').fill(SEED.email);
  await page.getByLabel('Пароль', { exact: true }).fill(SEED.password);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.waitForURL(url + '/patients');
}

// Session cookie for direct API calls from tests.
async function apiSession(url) {
  const res = await fetch(url + '/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: SEED.email, password: SEED.password }),
  });
  const cookie = (res.headers.get('set-cookie') || '').split(';')[0];
  const call = async (p, opts = {}) => {
    const r = await fetch(url + p, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    return { status: r.status, json: await r.json() };
  };
  return { cookie, call };
}

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngBytes(size = 64) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 3);
    for (let x = 0; x < size; x++) { row[1 + x * 3] = 200; row[2 + x * 3] = 90; row[3 + x * 3] = 40; }
    rows.push(row);
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

const pngDataUrl = () => 'data:image/png;base64,' + pngBytes().toString('base64');

module.exports = { ROOT, SEED, startServer, openBrowser, signIn, apiSession, pngBytes, pngDataUrl };
