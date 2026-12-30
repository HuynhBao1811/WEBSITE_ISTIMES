// The unique MSSV index requires distinct values even before the first survey.
// ':' cannot occur in a student number accepted by the roster validator.
const pending = (id) => 'PENDING:' + id;
function present(row) {
  if (row?.mssv && row.mssv === pending(row.id)) row.mssv = '';
  if (row && (!row.mssv || !row.fullName || !row.unit)) row.needsIdentity = true;
  return row;
}

const idCollation = { locale: 'en', strength: 2 };
async function nextId(Delegate, session) {
  const last = await Delegate.findOne({ id: /^IS_[0-9]+$/i }, 'id')
    .collation({ locale: 'en', numericOrdering: true })
    .sort({ id: -1 })
    .session(session)
    .lean();
  return formatId(BigInt(last?.id.slice(3) || '0') + 1n);
}

const formatId = (number) => 'IS_' + String(number).padStart(3, '0');

async function assignMissingIds(Delegate, session, rows) {
  if (rows.every((r) => r.id)) return 0;
  // Reserve explicit codes from the entire sheet, including later rows.
  const reserved = new Set(rows.map((r) => r.id.toUpperCase()));
  let number = BigInt((await nextId(Delegate, session)).slice(3));
  let count = 0;
  for (const row of rows) {
    if (row.id) continue;
    while (reserved.has(formatId(number))) number++;
    row.id = formatId(number++);
    count++;
  }
  return count;
}

// One-time initialization only. Never re-enable an explicitly revoked grant.
async function enroll(mongoose, emails) {
  const Delegate = mongoose.model('Delegate');
  const AdminGrant = mongoose.model('AdminGrant');
  const User = mongoose.model('User');
  return mongoose.connection.transaction(async (session) => {
    const added = [];
    const granted = [];
    for (const email of emails) {
      const grant = await AdminGrant.findOne({ email }).session(session);
      if (grant?.active === false) throw new Error('Quyền đã bị thu hồi.');
      if (!grant) {
        await AdminGrant.create(
          [
            {
              email,
              active: true,
              owner: email === require('./auth').OWNER,
              grantedBy: 'Hệ thống',
            },
          ],
          { session },
        );
        granted.push(email);
      }
      await User.updateOne(
        { email, role: { $ne: 'admin' } },
        { $set: { role: 'admin' } },
        { session },
      );
      const existing = await Delegate.findOne({ email }).session(session);
      if (existing) {
        if (existing.active === false || existing.kind !== 'Chính thức')
          throw new Error('Kiểm tra lại hồ sơ ' + existing.id);
        continue;
      }
      const id = await nextId(Delegate, session);
      await Delegate.create(
        [{ id, email, mssv: pending(id), kind: 'Chính thức', active: true, checkedIn: false }],
        { session },
      );
      added.push(id);
    }
    if (granted.length)
      await mongoose.model('Audit').create(
        [
          {
            actor: 'Hệ thống',
            action: 'Khởi tạo quyền quản trị',
            detail: granted.join(', '),
            time: new Date(),
          },
        ],
        { session },
      );
    if (added.length)
      await mongoose.model('Audit').create(
        [
          {
            actor: 'Hệ thống',
            action: 'Thêm đại biểu chính thức',
            detail: added.join(', '),
            time: new Date(),
          },
        ],
        { session },
      );
    return added;
  });
}

module.exports = { pending, present, nextId, enroll, assignMissingIds, idCollation };
