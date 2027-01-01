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
  const admin = await session(require('./auth').OWNER),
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
  await m.model('AdminGrant').create({
    email: require('./auth').OWNER,
    owner: true,
    active: true,
    grantedBy: 'Test',
  });
  assert.equal((await call('index?route=state')).user.owner, true);
  assert.equal((await call('auth/admins')).admins.filter((a) => a.owner).length, 1);
  await call('state', null, '', 401);
  assert.equal((await call('state', null, user)).mine, null);
  await call('survey', {}, user, 403);
  await call('rsvp', { rsvp: true }, user, 403);
  const row = { email, mssv: 'K001', id: 'ĐB-001', unit: 'K01', fullName: 'Test' };
  await call('import', { rows: [row] });
  await call(
    'import',
    {
      skipExisting: false,
      rows: [{ ...row, email: 'second@st.uel.edu.vn', mssv: 'K002', id: 'ĐB-002' }, row],
    },
    admin,
    409,
  );
  assert.equal((await call('state')).rows.length, 1);
  await call('import', { rows: [row] }, user, 403);
  await call('auth/password', { password: 'temporary-test!' }, user);
  const login = await call('auth/login', { username: 'K001', password: 'temporary-test!' }, '');
  assert.equal((await call('state', null, login.token)).mine.id, row.id);
  await call('survey', {}, user, 400);
  assert.equal((await call('state')).config.checkinOpen, false);
  await call('checkin-gate', { open: true }, user, 403);
  await call('checkin-gate', { open: 'false' }, admin, 400);
  await call('checkin', { manual: true, code: row.mssv }, admin, 409);
  await call('draft', { gender: 'Nữ' }, user);
  const survey = { dob: '2004-01-01', email: 'other@example.org', checkedIn: true };
  for (const [k, v] of Object.entries(require('../src/app/fields.json')))
    survey[k] = k === 'achievements' ? [] : v[1];
  await call('rsvp', { rsvp: 'false' }, user, 400);
  await call('rsvp', { rsvp: false }, user);
  const beforeSurvey = (await call('state', null, user)).mine;
  assert.equal(beforeSurvey.rsvp, false);
  assert.ok(!beforeSurvey.qr && !beforeSurvey.submittedAt);
  await call('survey', { ...survey, rsvp: true }, user);
  const submitted = (await call('state', null, user)).mine;
  assert.equal(submitted.rsvp, true);
  await call('survey', { ...survey, dob: '2000-01-01' }, user, 409);
  await call('draft', { gender: 'Nam' }, user, 409);
  assert.deepEqual((await call('state', null, user)).mine, submitted);
  await call('rsvp', { rsvp: false, checkedIn: true }, user);
  assert.equal((await call('rsvp', { rsvp: false }, user)).duplicate, true);
  assert.equal((await call('state')).rows[0].rsvp, false);
  const { mine, rows } = await call('state', null, user);
  assert.equal(mine.qr, submitted.qr);
  assert.equal(mine.submittedAt, submitted.submittedAt);
  assert.deepEqual(mine.profile, submitted.profile);
  assert.equal(rows.length, 0);
  assert.equal(mine.email, email);
  assert.equal(mine.checkedIn, false);
  await call('checkin', { code: mine.qr }, admin, 409);
  await call('checkin', { manual: true, code: row.mssv }, admin, 409);
  await call('checkin-gate', { open: true });
  assert.equal((await call('checkin-gate', { open: true })).duplicate, true);
  await call('config', { title: 'Test', date: '2027-01-17', checkinOpen: false });
  assert.equal((await call('state')).config.checkinOpen, true);
  const scans = await Promise.all(
    Array.from({ length: 6 }, () => call('checkin', { code: mine.qr })),
  );
  assert.equal(scans.filter((r) => !r.duplicate).length, 1);
  assert.equal(new Set(scans.map((r) => r.arrived)).size, 1);
  await call('checkin-gate', { open: false });
  assert.equal((await call('state', null, user)).mine.arrived, scans[0].arrived);
  await call('checkin', { code: mine.qr }, admin, 409);
  await call('checkin', { manual: true, code: row.id }, admin, 409);
  await call('checkin-gate', { open: true });
  assert.equal((await call('checkin', { manual: true, code: row.id })).duplicate, true);
  assert.equal((await call('audit')).filter((r) => r.action === 'Cổng điểm danh').length, 3);
  const report = await call('reports', {});
  await call('rsvp', { rsvp: true }, user);
  assert.equal((await call('reports/' + report.id)).rows[0].rsvp, false);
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
  await call('delegates', { ...manual(1), gender: 'invalid' }, admin, 400);
  const added = await Promise.all([1, 2, 3, 4].map((i) => call('delegates', manual(i))));
  assert.deepEqual(added.map((d) => d.id).sort(), ['IS_001', 'IS_002', 'IS_003', 'IS_004']);
  const saved = (await call('state')).rows;
  assert.equal(saved.find((d) => d.mssv === 'KNEW1').gender, 'Nữ');
  assert.equal(saved.find((d) => d.mssv === 'KNEW2').gender, 'Nam');
  await call('delegates', manual(1), admin, 409);
  await call('import', { rows: [{ ...manual(9), id: 'IS_099' }] });
  await call('manage', { id: 'IS_099', action: 'Rút khỏi danh sách', reason: 'test' });
  assert.equal((await call('delegates', manual(10))).id, 'IS_100');
  const batch = ['', 'is_102', '  ', 'ĐB-XYZ', ''].map((id, i) => ({ ...manual(20 + i), id }));
  assert.equal((await call('import', { rows: batch })).assigned, 3);
  const imported = (await call('state')).rows;
  assert.deepEqual(
    batch.map((r) => imported.find((d) => d.email === r.email).id),
    ['IS_101', 'is_102', 'IS_103', 'ĐB-XYZ', 'IS_104'],
  );
  const blank = (i) => ({ ...manual(i), id: '' });
  await call('import', { rows: [blank(30), { ...manual(31), id: 'IS_102' }] }, admin, 409);
  await call('import', { rows: [blank(30), { ...manual(31), id: 'a'.repeat(33) }] }, admin, 400);
  await call('import', { rows: [blank(30), { ...blank(31), email: row.email }] }, admin, 409);
  assert.equal((await call('state')).rows.length, imported.length);
  await Promise.all([30, 32].map((i) => call('import', { rows: [blank(i), blank(i + 1)] })));
  const concurrent = (await call('state')).rows;
  const codes = [30, 31, 32, 33].map((i) => concurrent.find((d) => d.email === manual(i).email).id);
  assert.ok(codes[0] < codes[1] && codes[2] < codes[3]);
  assert.deepEqual(codes.sort(), ['IS_105', 'IS_106', 'IS_107', 'IS_108']);
  const before = await call('state');
  assert.equal(before.mine, null);
  await call('delegates', { ...manual(11), email: before.user.email });
  const dual = await call('state');
  assert.equal(dual.user.role, 'admin');
  assert.equal(dual.mine.kind, 'Chính thức');
  assert.equal(dual.mine.mssv, 'KNEW11');
  assert.equal(dual.rows.length, before.rows.length + 1);
  assert.ok(!dual.mine.qr);
  await call('draft', { gender: 'Nữ' });
  await call('survey', survey);
  const own = (await call('state')).mine;
  assert.ok(own.qr);
  const otherAdmin = await session(require('./auth').ADMIN_EMAILS[1]);
  const review = { ...own, action: 'Lưu thông tin', absence: '', review: 'Cần xác minh' };
  await call('manage', review, otherAdmin);
  await call('manage', { ...review, review: 'Theo danh sách' }, admin, 403);
  await call('manage', { ...review, review: 'Theo danh sách' }, otherAdmin);
  await call('checkin', { code: own.qr }, otherAdmin);
  const after = await call('state');
  assert.equal(after.mine.checkedIn, true);
  assert.equal(after.rows.filter((r) => r.email === before.user.email).length, 1);
  const { enroll } = require('./roster');
  const { ADMIN_EMAILS } = require('./auth');
  assert.equal((await enroll(m, ADMIN_EMAILS)).length, 4);
  assert.deepEqual(await enroll(m, ADMIN_EMAILS), []);
  assert.equal(await m.model('AdminGrant').countDocuments({ active: true }), 5);
  assert.equal((await m.model('User').findOne({ email: ADMIN_EMAILS[1] })).role, 'admin');
  assert.equal((await call('state')).mine.qr, own.qr);
  const invited = (await call('state', null, otherAdmin)).mine;
  assert.equal(invited.needsIdentity, true);
  assert.equal(invited.mssv, '');
  assert.ok(!invited.qr);
  const sheet = [
    { ...row, id: '' },
    { ...blank(11), email: own.email.toUpperCase(), fullName: 'Không ghi đè' },
    ...ADMIN_EMAILS.filter((e) => e !== own.email).map((email, i) => ({ ...blank(50 + i), email })),
    ...Array.from({ length: 144 }, (_, i) => ({
      ...blank(1000 + i),
      kind: i < 35 ? 'Chính thức' : 'Dự khuyết',
    })),
  ];
  const Delegate = m.model('Delegate');
  const old = await Delegate.find().sort({ id: 1 }).lean();
  await call('import-preview', { rows: sheet }, user, 403);
  const plan = await call('import-preview', { rows: sheet });
  assert.equal(plan.skipped, 6);
  assert.equal(plan.added, 144);
  assert.equal(await Delegate.countDocuments(), old.length);
  const expected = plan.results.map((r) => r.existingId || null);
  await call('import', { rows: sheet, expected: [] }, admin, 409);
  const result = await call('import', { rows: sheet, expected });
  assert.equal(result.added, 144);
  assert.equal(result.assigned, 144);
  assert.equal(result.skipped, 6);
  const repeat = await call('import', { rows: sheet });
  assert.equal(repeat.added, 0);
  assert.equal(repeat.skipped, 150);
  assert.equal(await Delegate.countDocuments(), old.length + 144);
  assert.deepEqual(
    await Delegate.find({ _id: { $in: old.map((d) => d._id) } })
      .sort({ id: 1 })
      .lean(),
    old,
  );
  const mismatch = await call('import-preview', { rows: [{ ...blank(600), mssv: row.mssv }] });
  assert.ok(mismatch.results[0].error);
  await call(
    'import',
    { rows: [{ ...blank(601), email: invited.email, mssv: own.mssv }] },
    admin,
    409,
  );
  await call('survey', survey, otherAdmin, 400);
  const identity = { fullName: 'Test Admin', unit: 'K01', mssv: 'K999' };
  await call('draft', identity, otherAdmin);
  assert.equal((await call('state', null, otherAdmin)).mine.draft.mssv, 'K999');
  await call('survey', { ...survey, ...identity, mssv: row.mssv }, otherAdmin, 409);
  await call('survey', { ...survey, ...identity, kind: 'Other' }, otherAdmin);
  const completed = (await call('state', null, otherAdmin)).mine;
  assert.equal(completed.mssv, 'K999');
  assert.equal(completed.kind, 'Chính thức');
  assert.equal(completed.email, invited.email);
  assert.ok(completed.qr);
  const partial = { email: 'partial@st.uel.edu.vn', fullName: 'Partial', kind: 'Dự khuyết' };
  const partialUser = await session(partial.email);
  const incompleteRows = [partial, { mssv: 'K880' }, { mssv: 'K881' }];
  await call('import', { rows: [{ fullName: 'Missing both' }] }, admin, 400);
  assert.ok(
    (await call('import-preview', { rows: incompleteRows })).results.every((r) => r.incomplete),
  );
  await call('import', { rows: incompleteRows });
  const pendingRow = (await call('state', null, partialUser)).mine;
  assert.equal(pendingRow.mssv, '');
  const patch = {
    id: pendingRow.id,
    action: 'Lưu thông tin',
    mssv: 'K882',
    fullName: 'Partial',
    unit: 'K88',
    review: 'Theo danh sách',
    absence: '',
    supplement: { gender: 'Nữ' },
  };
  await call('manage', patch, partialUser, 403);
  await call('manage', patch);
  const filled = (await call('state', null, partialUser)).mine;
  assert.equal(filled.mssv, 'K882');
  assert.equal(filled.kind, 'Dự khuyết');
  assert.equal(filled.profile.gender, 'Nữ');
  assert.ok(!filled.submittedAt && !filled.qr);
  const submissions = await Promise.all(
    [survey, { ...survey, dob: '2002-02-02' }].map((body) =>
      fetch('http://127.0.0.1:' + server.address().port + '/api/survey', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + partialUser, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    ),
  );
  assert.deepEqual(submissions.map((res) => res.status).sort(), [200, 409]);
  const frozen = (await call('state', null, partialUser)).mine;
  await call('manage', { ...patch, supplement: { dob: '2001-02-03' } });
  assert.equal((await call('state', null, partialUser)).mine.profile.dob, frozen.profile.dob);
  const byStudent = (await call('state')).rows.find((d) => d.mssv === 'K880');
  await call('manage', { ...patch, id: byStudent.id, email: 'new880@st.uel.edu.vn' });
  assert.equal(
    (await call('state')).rows.find((d) => d.id === byStudent.id).email,
    'new880@st.uel.edu.vn',
  );
  const officialUser = await session('new880@st.uel.edu.vn');
  await call('survey', { ...survey, achievements: ['Văn thể mỹ'] }, officialUser);
  const official = (await call('state', null, officialUser)).mine;
  assert.equal(official.profile.achievements[0], require('../src/app/fields.json').achievements[8]);
  const beforeSwap = await call('state');
  assert.equal(beforeSwap.config.limit, 80);
  const count = beforeSwap.rows.filter((r) => r.summoned).length;
  assert.ok(!beforeSwap.rows.find((r) => r.id === frozen.id).summoned);
  const options = await call('checkin', { code: frozen.qr });
  assert.deepEqual(
    options.choices.map((r) => r.id),
    [official.id],
  );
  await call('checkin', { code: frozen.qr, replaces: row.id }, admin, 409);
  await call('checkin', { code: frozen.qr, replaces: official.id });
  await call('checkin', { code: official.qr }, admin, 409);
  assert.ok((await call('checkin', { code: frozen.qr })).duplicate);
  const snapshot = await call('reports/' + (await call('reports', {})).id);
  assert.equal(snapshot.rows.length, count);
  assert.ok(snapshot.rows.some((r) => r.id === frozen.id && r.replaces === official.id));
  assert.ok(!snapshot.rows.some((r) => r.id === official.id));
  await call('manage', { id: frozen.id, action: 'Hủy điểm danh', reason: 'test' });
  await call('checkin', { code: official.qr });
  await call('checkin', { code: frozen.qr }, admin, 409);
  const fill = Array.from({ length: 80 - count }, (_, i) => ({
    ...blank(9000 + i),
    kind: i % 2 ? 'Đương nhiên' : 'Chỉ định',
  }));
  await call('import', { rows: fill });
  await call('delegates', manual(8000), admin, 409);
  await call('import', { rows: [blank(8001)] }, admin, 409);
  await call('delegates', { ...manual(8002), kind: 'Dự khuyết' });
  assert.equal((await call('state')).rows.filter((r) => r.summoned).length, 80);
  await call('config', { title: 'Test', date: '2027-01-17', locked: true });
  await call('survey', survey, user, 409);
  const extra = { email: 'extra@st.uel.edu.vn', permissions: ['checkin'] };
  await call('auth/admins', extra, otherAdmin, 403);
  await call('auth/admins', extra);
  await call('auth/revoke', extra);
  const limit = { email: invited.email, permissions: ['checkin'] };
  await call('auth/admins/permissions', limit, otherAdmin, 403);
  await call('auth/revoke', { email: before.user.email }, otherAdmin, 403);
  await call('auth/revoke', { email: before.user.email }, admin, 400);
  await call('auth/admins/permissions', { ...limit, permissions: ['owner'] }, admin, 400);
  await call('auth/admins/permissions', limit);
  const limited = await call('state', null, otherAdmin);
  assert.deepEqual(limited.user.permissions, ['checkin']);
  assert.equal(limited.mine.qr, completed.qr);
  assert.ok(limited.rows.every((r) => !r.profile && !r.email && !r.qr));
  assert.equal(limited.groups.length, 0);
  for (const path of ['reports', 'audit', 'auth/admins', 'card/' + own.id, 'reports/' + report.id])
    await call(path, null, otherAdmin, 403);
  for (const path of ['config', 'checkin-gate', 'delegates', 'import', 'reports'])
    await call(path, {}, otherAdmin, 403);
  for (const action of ['Lưu thông tin', 'Rút khỏi danh sách', 'Cấp lại QR', 'Thu hồi QR'])
    await call('manage', { id: own.id, action }, otherAdmin, 403);
  assert.ok((await call('checkin', { code: own.qr }, otherAdmin)).duplicate);
  await call('auth/admins/permissions', { ...limit, permissions: ['stats', 'gate'] });
  const summary = await call('state', null, otherAdmin);
  assert.ok(summary.groups.length);
  assert.ok(summary.rows.every((r) => !r.fullName && !r.mssv && !r.profile));
  await call('checkin-gate', { open: false }, otherAdmin);
  await call('checkin', { code: own.qr }, otherAdmin, 403);
  await call('auth/admins/permissions', { ...limit, permissions: [] });
  const noRights = await call('state', null, otherAdmin);
  assert.deepEqual(noRights.user.permissions, []);
  assert.equal(noRights.mine.qr, completed.qr);
  await call('checkin-gate', { open: true }, otherAdmin, 403);
  await call('auth/revoke', limit);
  await call('state', null, otherAdmin, 401);
  assert.equal((await m.model('Delegate').findOne({ email: invited.email })).qr, completed.qr);
  await call('auth/admins', limit);
  assert.equal((await call('auth/admins')).admins.length, require('./auth').ADMIN_EMAILS.length);
});
