const fields = require('../src/app/fields.json');
const {
  limit,
  kinds,
  canonicalKind,
  summoned,
  normalizeAchievements,
} = require('./congress-rules');
const { pending, present, nextId, assignMissingIds, idCollation } = require('./roster');
const randomQR = () => require('crypto').randomBytes(32).toString('hex');
const defaults = {
  title: 'Đại hội đại biểu Đoàn TNCS Hồ Chí Minh Khoa Hệ thống Thông tin',
  date: '2027-01-17',
  place: '',
  term: '',
  locked: false,
  late: '',
};
function check(ok, safe, status = 400) {
  if (!ok) throw Object.assign(new Error(safe), { status, safe });
}
function str(v, max = 150) {
  return typeof v === 'string' && v.trim().length <= max ? v.trim() : '';
}
function date(v) {
  return (
    /^\d{4}-\d\d-\d\d$/.test(v) &&
    Number.isFinite(Date.parse(v)) &&
    new Date(v).toISOString().startsWith(v)
  );
}
function profile(input, complete) {
  normalizeAchievements(input);
  const p = { dob: str(input?.dob, 10) };
  check(!complete || (date(p.dob) && Date.parse(p.dob) < Date.now()), 'Ngày sinh không hợp lệ.');
  for (const [key, [label, ...options]] of Object.entries(fields)) {
    const value = input?.[key];
    if (key === 'achievements') {
      check(
        !complete || (Array.isArray(value) && value.every((v) => options.includes(v))),
        'Vui lòng xác nhận thành tích.',
      );
      if (Array.isArray(value)) p[key] = options.filter((v) => value.includes(v));
    } else {
      check(!complete || options.includes(value), 'Vui lòng chọn ' + label.toLowerCase() + '.');
      if (options.includes(value)) p[key] = value;
    }
  }
  return p;
}
function roster(row, i) {
  const mssv = str(row?.mssv, 32).toUpperCase(),
    email = str(row?.email, 254).toLowerCase(),
    id = str(row?.id, 32);
  const fullName = str(row?.fullName),
    unit = str(row?.unit),
    kind = row?.kind == null ? 'Chính thức' : canonicalKind(str(row.kind));
  check(!row?.kind || kind, 'Loại đại biểu không hợp lệ ở dòng ' + (i + 2));
  check(
    (mssv || email) &&
      [row?.mssv, row?.email, row?.id, row?.fullName, row?.unit, row?.kind].every(
        (v, j) =>
          v == null ||
          (typeof v === 'string' && v.trim().length <= [32, 254, 32, 150, 150, 150][j]),
      ) &&
      (!mssv || /^[A-Z0-9_-]+$/.test(mssv)) &&
      (!id || /^[ĐA-Z0-9_-]+$/i.test(id)) &&
      (!email || /^[^\s@]+@st\.uel\.edu\.vn$/.test(email)),
    'Dữ liệu đại biểu không hợp lệ ở dòng ' + (i + 2),
  );
  return {
    mssv,
    email: email || undefined,
    id,
    fullName,
    unit,
    kind,
    active: true,
    checkedIn: false,
  };
}
module.exports = (app, { mongoose, Delegate, requireUser, requireAdmin }) => {
  const model = (name, shape) =>
    mongoose.model(name, new mongoose.Schema(shape, { versionKey: false }));
  const Config = model('Congress', {
    _id: String,
    value: Object,
    checkinOpen: Boolean,
    checkinRevision: Number,
    rosterRevision: Number,
  });
  const Audit = model('Audit', {
    time: { type: Date, index: true },
    actor: String,
    action: String,
    detail: String,
  });
  const Report = model('Report', { time: Date, actor: String, config: Object, rows: [Object] });
  const active = { active: { $ne: false } };
  const config = async (session = null) => {
    const doc = await Config.findById('current').session(session).lean();
    return { ...defaults, ...doc?.value, limit, kinds, checkinOpen: doc?.checkinOpen === true };
  };
  const required = {
    audit: 'audit',
    reports: 'reports',
    'reports/:id': 'reports',
    'card/:id': 'qr',
    config: 'config',
    delegates: 'roster',
    import: 'roster',
    'import-preview': 'roster',
    'checkin-gate': 'gate',
    checkin: 'checkin',
  };
  const operations = new Map([
    ['Lưu thông tin', 'roster'],
    ['Rút khỏi danh sách', 'roster'],
    ['Hủy điểm danh', 'checkin'],
    ['Cấp lại QR', 'qr'],
    ['Thu hồi QR', 'qr'],
  ]);
  const route = (method, path, guard, handler) =>
    app[method]('/api/' + path, guard, async (req, res, next) => {
      try {
        if (guard === requireAdmin) {
          const key = path === 'manage' ? operations.get(req.body?.action) : required[path];
          check(
            key && req.authUser.permissions.includes(key),
            'Bạn chưa được cấp quyền thực hiện thao tác này.',
            403,
          );
        }
        res.json(await handler(req));
      } catch (err) {
        next(err);
      }
    });
  const admin = (path, handler) => route('get', path, requireAdmin, handler);
  const write = (path, action, handler, guard = requireAdmin) =>
    route('post', path, guard, async (req) => {
      const commit = () =>
        mongoose.connection.transaction(
          async (session) => {
            const result = await handler(req.body || {}, session, req.authUser);
            if (!result.duplicate && ['delegates', 'import', 'manage'].includes(path)) {
              // Serialize changes to the roster so concurrent imports cannot exceed the limit.
              await Config.updateOne(
                { _id: 'current' },
                { $inc: { rosterRevision: 1 } },
                { session, upsert: true },
              );
              const count = await Delegate.countDocuments({
                ...active,
                kind: { $in: kinds.slice(0, 3) },
              }).session(session);
              check(
                count <= limit,
                'Vượt quá 80 suất triệu tập. Vui lòng kiểm tra loại đại biểu.',
                409,
              );
            }
            if (!result.duplicate && !result.choices)
              await Audit.create(
                [
                  {
                    actor: req.authUser.email,
                    action,
                    detail: result.replaces
                      ? result.detail + ' thay ' + result.replaces
                      : result.detail || '',
                    time: new Date(),
                  },
                ],
                { session },
              );
            return result;
          },
          { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } },
        );
      // Only retry a collision on an automatically assigned ID, never on email or MSSV.
      for (let attempt = 0; ; attempt++) {
        try {
          return await commit();
        } catch (err) {
          const collision =
            err.keyPattern?.id || /index: (id_1|unique_delegate_code) dup key/.test(err.message);
          if (
            !['delegates', 'import'].includes(path) ||
            err.code !== 11000 ||
            !collision ||
            attempt >= 7
          )
            throw err;
        }
      }
    });
  route('get', 'state', requireUser, async ({ authUser: user }) => {
    const isAdmin = user.role === 'admin';
    const can = (key) => user.permissions.includes(key);
    const current = await config();
    const rows = isAdmin ? await Delegate.find(active, '-draft -qr').sort({ id: 1 }).lean() : [];
    const mine = await Delegate.findOne({ ...active, email: user.email }, '-notes').lean();
    normalizeAchievements(mine?.profile);
    normalizeAchievements(mine?.draft);
    for (const row of rows) {
      normalizeAchievements(row.profile);
      row.summoned = summoned(row);
    }
    let groups = [];
    if (can('stats')) {
      const { summarize } = await import('../src/app/statistics.mjs');
      const entries = Object.entries(fields).map(([key, [label, ...options]]) => ({
        key,
        label,
        options,
      }));
      groups = summarize(
        rows.filter((r) => r.summoned),
        current,
        entries,
      );
    }
    const visible = rows.map((row) => {
      const d = present(row);
      if (can('roster')) return d;
      const summary = {
        checkedIn: !!d.checkedIn,
        submittedAt: !!d.submittedAt,
        summoned: d.summoned,
      };
      if (can('checkin') || can('qr')) {
        const { id, fullName, unit, mssv, arrived, absence, needsIdentity, kind } = d;
        return {
          ...summary,
          id,
          fullName,
          unit,
          mssv,
          arrived,
          absence,
          needsIdentity,
          kind,
          replaces: d.replaces,
          replacedBy: d.replacedBy,
        };
      }
      if (can('screen') && d.checkedIn)
        return { ...summary, fullName: d.fullName, unit: d.unit, arrived: d.arrived };
      return summary;
    });
    return { user, config: current, rows: visible, groups, mine: present(mine) || null };
  });
  admin('audit', () => Audit.find().sort({ time: -1 }).limit(200).lean());
  admin('reports', () => Report.find({}, '-rows -config').sort({ time: -1 }).lean());
  admin('reports/:id', async (req) => {
    check(mongoose.isObjectIdOrHexString(req.params.id), 'Mã không hợp lệ.');
    const doc = await Report.findById(req.params.id).lean();
    check(doc, 'Không tìm thấy báo cáo.', 404);
    for (const r of doc.rows) normalizeAchievements(r.profile);
    return doc;
  });
  admin('card/:id', async (req) => {
    const d = await Delegate.findOne({ ...active, id: req.params.id }, 'qr').lean();
    check(d?.qr, 'Thẻ chưa được cấp hoặc đã thu hồi.');
    return d;
  });
  write('config', 'Cập nhật cấu hình', async (b, s) => {
    const value = {
      title: str(b.title, 300),
      term: str(b.term),
      date: str(b.date),
      place: str(b.place),
      locked: b.locked === true,
      late: str(b.late),
    };
    check(
      value.title &&
        date(value.date) &&
        (!value.late || /^([01]\d|2[0-3]):[0-5]\d$/.test(value.late)),
      'Kiểm tra tên, ngày và giờ Đại hội.',
    );
    await Config.updateOne({ _id: 'current' }, { value }, { upsert: true, session: s });
    return { detail: value.title + (value.locked ? ' · Khóa phiếu' : ' · Mở phiếu') };
  });
  write('delegates', 'Thêm đại biểu', async (b, s) => {
    check(!b.gender || ['Nam', 'Nữ'].includes(b.gender), 'Vui lòng chọn giới tính Nam hoặc Nữ.');
    // Include withdrawn delegates and IDs previously loaded from Excel.
    const id = await nextId(Delegate, s);
    const row = roster({ ...b, id }, 0);
    await Delegate.create(
      [{ ...row, mssv: row.mssv || pending(id), gender: b.gender || undefined }],
      { session: s },
    );
    return { id, detail: id };
  });
  async function planImport(b, s = null) {
    check(
      Array.isArray(b?.rows) && b.rows.length && b.rows.length <= 2000,
      'Chọn từ 1 đến 2.000 dòng.',
    );
    const existing = await Delegate.find({}, 'id email mssv active').session(s).lean();
    const byEmail = new Map(existing.map((d) => [d.email?.toLowerCase(), d]));
    const byStudent = new Map(existing.map((d) => [d.mssv?.toUpperCase(), d]));
    const byCode = new Map(existing.map((d) => [d.id.toUpperCase(), d]));
    const seen = { email: new Set(), mssv: new Set(), id: new Set() };
    const rows = [];
    const results = b.rows.map((input, i) => {
      const error = (message, status = 409) => ({ error: message, status });
      let row;
      try {
        row = roster(input, i);
      } catch (err) {
        if (!err.safe) throw err;
        return error(
          err.safe.startsWith('Loại')
            ? err.safe
            : 'Cần MSSV hoặc email UEL. Kiểm tra định dạng mã và email.',
          400,
        );
      }
      const { email, mssv } = row;
      const id = row.id.toUpperCase();
      if (
        (email && seen.email.has(email)) ||
        (mssv && seen.mssv.has(mssv)) ||
        (id && seen.id.has(id))
      )
        return error('Trùng mã, MSSV hoặc email trong tệp.', 400);
      seen.email.add(email);
      seen.mssv.add(mssv);
      if (id) seen.id.add(id);
      const student = mssv && byStudent.get(mssv);
      const match =
        (email && byEmail.get(email)) || (student && (!email || !student.email) ? student : null);
      const code = id && byCode.get(id);
      if (code && code !== match) return error('Mã ĐB đã thuộc hồ sơ khác.');
      if (student && student !== match) return error('MSSV đã gắn với email khác.');
      if (match) {
        if (match.active === false) return error('Hồ sơ đã rút khỏi danh sách.');
        if (mssv && match.mssv && match.mssv !== pending(match.id) && student !== match)
          return error('Email đã gắn với MSSV khác.');
        return { existingId: match.id };
      }
      rows.push(row);
      return { incomplete: !email || !mssv || !row.fullName || !row.unit || !row.kind };
    });
    return { rows, results, skipped: results.filter((r) => r.existingId).length };
  }
  route('post', 'import-preview', requireAdmin, async ({ body }) => {
    const { rows, results, skipped } = await planImport(body);
    return { results, skipped, added: rows.length };
  });
  write('import', 'Nhập danh sách', async (b, s) => {
    const { rows, results, skipped } = await planImport(b, s);
    const index = results.findIndex((r) => r.error);
    if (index >= 0)
      check(false, 'Dòng ' + (index + 2) + ' · ' + results[index].error, results[index].status);
    check(!skipped || b.skipExisting !== false, 'Có đại biểu đã tồn tại. Chưa nhập dữ liệu.', 409);
    if (b.expected !== undefined)
      check(
        Array.isArray(b.expected) &&
          b.expected.length === results.length &&
          results.every((r, i) => (r.existingId || null) === b.expected[i]),
        'Danh sách đã thay đổi. Vui lòng chọn lại tệp để kiểm tra.',
        409,
      );
    if (!rows.length) return { duplicate: true, added: 0, skipped, assigned: 0 };
    const assigned = await assignMissingIds(Delegate, s, rows);
    for (const row of rows) if (!row.mssv) row.mssv = pending(row.id);
    await Delegate.insertMany(rows, { session: s, ordered: true });
    return {
      detail: 'Thêm ' + rows.length + ' đại biểu · Bỏ qua ' + skipped,
      assigned,
      added: rows.length,
      skipped,
    };
  });
  function setRsvp(d, value) {
    check(typeof value === 'boolean', 'Vui lòng chọn Có hoặc Không.');
    if (d.rsvp === value) return false;
    d.rsvp = value;
    d.rsvpAt = new Date();
    return true;
  }
  write(
    'rsvp',
    'Phúc đáp tham dự',
    async (b, s, user) => {
      const d = await Delegate.findOne({ ...active, email: user.email }).session(s);
      check(d, 'Không có tên trong danh sách triệu tập.', 403);
      const changed = setRsvp(d, b.rsvp);
      if (changed) await d.save({ session: s });
      return {
        detail: d.id + (d.rsvp ? ' · Có tham dự' : ' · Không tham dự'),
        rsvp: d.rsvp,
        rsvpAt: d.rsvpAt,
        duplicate: !changed,
      };
    },
    requireUser,
  );
  for (const submit of [true, false])
    write(
      submit ? 'survey' : 'draft',
      submit ? 'Gửi khai báo' : 'Lưu nháp',
      async (b, s, user) => {
        check(!(await config(s)).locked, 'BTC đã khóa phiếu khai báo.', 409);
        const d = await Delegate.findOne({ ...active, email: user.email }).session(s);
        check(d, 'Không có tên trong danh sách triệu tập.', 403);
        check(!d.submittedAt, 'Phiếu đã gửi. Vui lòng liên hệ Ban Tổ chức nếu cần bổ sung.', 409);
        const p = profile(b, submit);
        if (d.mssv === pending(d.id) || !d.fullName || !d.unit) {
          const identity = {
            fullName: d.fullName || str(b.fullName),
            unit: d.unit || str(b.unit),
            mssv: d.mssv === pending(d.id) ? str(b.mssv, 32).toUpperCase() : d.mssv,
          };
          if (submit) {
            check(
              identity.fullName && identity.unit && /^[A-Z0-9_-]+$/.test(identity.mssv),
              'Vui lòng kiểm tra họ tên, MSSV và Chi đoàn.',
            );
            Object.assign(d, identity);
          } else Object.assign(p, identity);
        }
        if (submit) {
          if (b.rsvp !== undefined) setRsvp(d, b.rsvp);
          d.qr = randomQR();
          d.profile = p;
          d.submittedAt = new Date();
          d.draft = undefined;
        } else d.draft = p;
        await d.save({ session: s });
        return { detail: d.id };
      },
      requireUser,
    );
  write('checkin-gate', 'Cổng điểm danh', async (b, s) => {
    check(typeof b.open === 'boolean', 'Trạng thái cổng không hợp lệ.');
    const current = await config(s);
    if (current.checkinOpen === b.open) return { duplicate: true, open: b.open };
    await Config.updateOne(
      { _id: 'current' },
      { $set: { checkinOpen: b.open } },
      { upsert: true, session: s },
    );
    return { detail: b.open ? 'Mở cổng điểm danh' : 'Đóng cổng điểm danh', open: b.open };
  });
  write('checkin', 'Điểm danh', async (b, s) => {
    const closed = 'Cổng điểm danh đang đóng.';
    check((await config(s)).checkinOpen, closed, 409);
    const code = str(b.code, 80);
    const manual = b.manual === true;
    check(manual ? !!code : /^[a-f0-9]{64}$/.test(code), 'Mã QR không hợp lệ.');
    const key = code.toUpperCase();
    const query = manual ? { $or: [{ mssv: key }, { id: key }] } : { qr: code };
    const lookup = Delegate.find({ ...active, ...query });
    if (manual) lookup.collation(idCollation);
    const matches = await lookup.limit(2).session(s);
    check(matches.length === 1, 'Mã không hợp lệ, bị trùng hoặc đã thu hồi.', 404);
    const d = matches[0];
    check(
      d.submittedAt && d.qr && (!d.review || d.review === 'Theo danh sách'),
      'Cần xác minh hồ sơ hoặc thẻ tại bàn hỗ trợ.',
      409,
    );
    const duplicate = !!d.checkedIn;
    if (!duplicate) {
      check(canonicalKind(d.kind), 'Cần bổ sung loại đại biểu trước khi điểm danh.', 409);
      check(!d.replacedBy, 'Suất này đã được đại biểu ' + d.replacedBy + ' thay thế.', 409);
      if (d.kind === 'Dự khuyết') {
        check(d.unit?.trim(), 'Thiếu Chi đoàn để xác định người thay thế.', 409);
        const choices = await Delegate.find(
          {
            ...active,
            kind: 'Chính thức',
            unit: d.unit,
            checkedIn: { $ne: true },
            replacedBy: null,
          },
          'id fullName absence -_id',
        )
          .collation(idCollation)
          .sort({ id: 1 })
          .session(s)
          .lean();
        check(choices.length, 'Chi đoàn không còn suất chính thức có thể thay thế.', 409);
        if (!b.replaces) return { choices, fullName: d.fullName, unit: d.unit, id: d.id };
        const target = choices.find((o) => o.id === b.replaces);
        check(
          target,
          'Chỉ được thay một đại biểu chính thức chưa có mặt trong cùng Chi đoàn.',
          409,
        );
        await Delegate.updateOne({ id: target.id }, { $set: { replacedBy: d.id } }, { session: s });
        d.replaces = target.id;
      } else check(!b.replaces, 'Chỉ đại biểu dự khuyết được thay thế.', 409);
      // A concurrent close must conflict with the scan, even under snapshot isolation.
      const gate = await Config.updateOne(
        { _id: 'current', checkinOpen: true },
        { $inc: { checkinRevision: 1 } },
        { session: s },
      );
      check(gate.matchedCount, closed, 409);
      check(
        (await Delegate.countDocuments({ ...active, checkedIn: true }).session(s)) < limit,
        'Đã đủ 80 đại biểu.',
        409,
      );
      d.checkedIn = true;
      d.arrived = new Date();
      d.absence = '';
      await d.save({ session: s });
    }
    return {
      detail: d.id,
      duplicate,
      fullName: d.fullName,
      unit: d.unit,
      arrived: d.arrived,
      replaces: d.replaces,
    };
  });
  write('manage', 'Điều chỉnh đại biểu', async (b, s, user) => {
    const d = await Delegate.findOne({ ...active, id: str(b.id) }).session(s);
    check(d, 'Không tìm thấy đại biểu.', 404);
    const reason = str(b.reason, 400);
    check(
      !d.replacedBy,
      'Hãy hủy điểm danh của đại biểu thay thế ' + d.replacedBy + ' trước.',
      409,
    );
    switch (b.action) {
      case 'Hủy điểm danh':
        check(reason && d.checkedIn, 'Cần lý do và lượt điểm danh hợp lệ.');
        if (d.replaces) {
          await Delegate.updateOne(
            { id: d.replaces, replacedBy: d.id },
            { $unset: { replacedBy: 1 } },
            { session: s },
          );
          d.replaces = undefined;
        }
        d.checkedIn = false;
        d.arrived = undefined;
        break;
      case 'Thu hồi QR':
      case 'Cấp lại QR':
        check(d.submittedAt, 'Chưa hoàn thành khai báo.');
        d.qr = b.action === 'Cấp lại QR' ? randomQR() : undefined;
        break;
      case 'Rút khỏi danh sách':
        check(reason && !d.checkedIn, 'Cần lý do và phải hủy điểm danh trước.');
        d.active = false;
        d.qr = undefined;
        break;
      case 'Lưu thông tin':
        check(
          !d.replaces || str(b.unit) === d.unit,
          'Hãy hủy điểm danh trước khi đổi Chi đoàn.',
          409,
        );
        if (b.mssv && d.mssv === pending(d.id)) {
          const mssv = str(b.mssv, 32).toUpperCase();
          check(/^[A-Z0-9_-]+$/.test(mssv), 'MSSV không hợp lệ.');
          d.mssv = mssv;
        }
        if (!d.email && b.email) {
          const email = str(b.email, 254).toLowerCase();
          check(/^[^\s@]+@st\.uel\.edu\.vn$/.test(email), 'Email UEL không hợp lệ.');
          d.email = email;
        }
        if (b.kind !== undefined) {
          check(str(b.kind) || (!d.kind && b.kind === ''), 'Vui lòng nhập loại đại biểu.');
          const kind = canonicalKind(str(b.kind));
          check(kind || !b.kind, 'Loại đại biểu không hợp lệ.');
          check(
            !d.checkedIn || kind === d.kind,
            'Hãy hủy điểm danh trước khi đổi loại đại biểu.',
            409,
          );
          d.kind = kind;
        }
        if (b.supplement) {
          const extra = profile(b.supplement, false);
          const saved = { ...d.profile };
          for (const [key, value] of Object.entries(extra)) {
            if (
              !value ||
              (saved[key] != null && saved[key] !== '') ||
              (key === 'gender' && d.gender)
            )
              continue;
            if (key === 'dob')
              check(date(value) && Date.parse(value) < Date.now(), 'Ngày sinh không hợp lệ.');
            saved[key] = value;
          }
          if (Object.keys(saved).length) d.profile = saved;
        }
        check(
          d.email !== user.email || b.review === (d.review || 'Theo danh sách'),
          'Bạn không thể tự thay đổi kết quả thẩm tra của mình.',
          403,
        );
        check(
          (!d.fullName || str(b.fullName)) &&
            (!d.unit || str(b.unit)) &&
            ['', 'Vắng có phép', 'Vắng không phép'].includes(b.absence) &&
            ['Theo danh sách', 'Cần xác minh', 'Không đủ tư cách'].includes(b.review),
          'Kiểm tra họ tên, Chi đoàn và trạng thái.',
        );
        check(!d.checkedIn || !b.absence, 'Không thể đánh dấu vắng cho đại biểu đã đến.');
        d.fullName = str(b.fullName);
        d.unit = str(b.unit);
        d.absence = b.absence;
        d.notes = str(b.notes, 500);
        d.review = b.review;
        break;
      default:
        check(false, 'Thao tác không hợp lệ.');
    }
    await d.save({ session: s });
    return { detail: [d.id, b.action, reason].filter(Boolean).join(' · ') };
  });
  write('reports', 'Chốt số liệu', async (_, s, user) => {
    const rows = (
      await Delegate.find(active, '-qr -draft -notes').sort({ id: 1 }).session(s).lean()
    ).filter(summoned);
    check(rows.length, 'Chưa có đại biểu.');
    const [report] = await Report.create(
      [{ rows: rows.map(present), config: await config(s), time: new Date(), actor: user.email }],
      { session: s },
    );
    return { detail: rows.length + ' đại biểu', id: report.id };
  });
};
