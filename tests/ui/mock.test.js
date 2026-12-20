const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, apiSession, pngDataUrl } = require('./helpers');

test('stand-in answers status and serves the shell for app paths', async () => {
  const s = await startServer();
  try {
    const st = await (await fetch(s.url + '/api/status')).json();
    assert.equal(st.diagnostic_models, 8);
    const html = await (await fetch(s.url + '/patients/P-0001')).text();
    assert.match(html, /<main id="screen"/);
  } finally { await s.stop(); }
});

test('login then studies lists the seed studies', async () => {
  const s = await startServer();
  try {
    const { cookie, call } = await apiSession(s.url);
    assert.match(cookie, /^iris_session=/);
    const { status, json } = await call('/api/studies');
    assert.equal(status, 200);
    assert.equal(json.studies.length, 6);
    for (const st of json.studies) {
      assert.ok(['ai', 'draft', 'reviewed'].includes(st.status));
      assert.equal(st.result.analyses.length, 8);
    }
  } finally { await s.stop(); }
});

test('analyze rejects not-eye image until forced', async () => {
  const s = await startServer();
  try {
    const { call } = await apiSession(s.url);
    const body = { patient_label: 'P-0009', eye_side: 'right', study_type: 'auto',
      images: { image: { filename: 'not-eye.png', data: pngDataUrl() } } };
    const first = await call('/api/analyze', { method: 'POST', body });
    assert.equal(first.json.status, 'not_eye_image');
    const forced = await call('/api/analyze', { method: 'POST', body: { ...body, force_gate: true } });
    assert.equal(forced.json.status, 'ok');
    assert.equal(forced.json.study.patient_label, 'P-0009');
    const pts = await call('/api/patients');
    assert.ok(pts.json.patients.some(p => p.code === 'P-0009'));
  } finally { await s.stop(); }
});
