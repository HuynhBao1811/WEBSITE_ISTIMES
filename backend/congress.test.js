const test = require('node:test'),
  assert = require('node:assert/strict');
const { MongoMemoryReplSet } = require('mongodb-memory-server-core');
const crypto = require('node:crypto');
test('roster, private survey, password, concurrent scans and frozen reports', async (t) => {
  const db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  process.env.MONGODB_URI = db.getUri();
  const m = require('mongoose');
  t.after(async () => {
    await m.disconnect();
    await db.stop();
  });
  const { app, connect } = require('./server');
  await connect();
  const proxy = require('express')();
  proxy.use((req, res, next) =>
    req.url.startsWith('/api/index?') ? require('../api/index')(req, res) : next(),
  );
  proxy.use(app);
  const server = proxy.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  async function session(email) {
    const u = await m.model('User').create({ email, fullName: 'Test' });
    const token = crypto.randomBytes(32).toString('hex');
    await m.model('AuthSession').create({
      userId: u._id,
      tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
      googleAt: new Date(),
      expiresAt: new Date(Date.now() + 600000),
    });
    return token;
  }
  const admin = await session(require('./auth').ADMIN_EMAILS[0]),
    email = 'test@st.uel.edu.vn',
    user = await session(email);
  async function call(path, body, token = admin, status = 200) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json();
    assert.equal(response.status, status, path + ' ' + JSON.stringify(data));
    return data;
  }
  assert.equal((await call('index?route=state')).user.role, 'admin');
  await call('state', null, '', 401);
  assert.equal((await call('state', null, user)).mine, null);
  await call('survey', {}, user, 403);
  const row = { email, mssv: 'K001', id: 'ĐB-001', unit: 'K01', fullName: 'Test' };
  await call('import', { rows: [row] });
  await call(
    'import',
    { rows: [{ ...row, email: 'second@st.uel.edu.vn', mssv: 'K002', id: 'ĐB-002' }, row] },
    admin,
    409,
  );
  assert.equal((await call('state')).rows.length, 1);
  await call('import', { rows: [row] }, user, 403);
  await call('auth/password', { password: 'temporary-test!' }, user);
  const login = await call('auth/login', { username: 'K001', password: 'temporary-test!' }, '');
  assert.equal((await call('state', null, login.token)).mine.id, row.id);
  await call('survey', {}, user, 400);
  await call('checkin', { manual: true, code: row.mssv }, admin, 409);
  await call('draft', { gender: 'Nữ' }, user);
  const survey = { dob: '2004-01-01', email: 'other@example.org', checkedIn: true };
  for (const [k, v] of Object.entries(require('../src/app/fields.json')))
    survey[k] = k === 'achievements' ? [] : v[1];
  await call('survey', survey, user);
  const { mine, rows } = await call('state', null, user);
  assert.equal(rows.length, 0);
  assert.equal(mine.email, email);
  assert.equal(mine.checkedIn, false);
  const scans = await Promise.all(
    Array.from({ length: 6 }, () => call('checkin', { code: mine.qr })),
  );
  assert.equal(scans.filter((r) => !r.duplicate).length, 1);
  assert.equal(new Set(scans.map((r) => r.arrived)).size, 1);
  const report = await call('reports', {});
  await call('manage', { id: row.id, action: 'Hủy điểm danh', reason: 'test' });
  await call('manage', { id: row.id, action: 'Thu hồi QR' });
  await call('checkin', { code: mine.qr }, admin, 404);
  assert.equal((await call('reports/' + report.id)).rows[0].checkedIn, true);
  const manual = (i) => ({
    ...row,
    id: 'FAKE',
    mssv: 'KNEW' + i,
    email: 'new' + i + '@st.uel.edu.vn',
    gender: i % 2 ? 'Nữ' : 'Nam',
  });
  await call('delegates', manual(1), user, 403);
  await call('delegates', { ...manual(1), gender: '' }, admin, 400);
  const added = await Promise.all([1, 2, 3, 4].map((i) => call('delegates', manual(i))));
  assert.deepEqual(added.map((d) => d.id).sort(), ['IS_001', 'IS_002', 'IS_003', 'IS_004']);
  const saved = (await call('state')).rows;
  assert.equal(saved.find((d) => d.mssv === 'KNEW1').gender, 'Nữ');
  assert.equal(saved.find((d) => d.mssv === 'KNEW2').gender, 'Nam');
  await call('delegates', manual(1), admin, 409);
  await call('import', { rows: [{ ...manual(9), id: 'IS_099' }] });
  await call('manage', { id: 'IS_099', action: 'Rút khỏi danh sách', reason: 'test' });
  assert.equal((await call('delegates', manual(10))).id, 'IS_100');
  await call('config', { title: 'Test', date: '2027-01-17', locked: true });
  await call('survey', survey, user, 409);
  await call('auth/admins', { email: 'extra@st.uel.edu.vn' });
  await call('auth/revoke', { email: 'extra@st.uel.edu.vn' });
  assert.equal((await call('auth/admins')).admins.length, require('./auth').ADMIN_EMAILS.length);
});
