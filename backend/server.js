// backend/server.js
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const { createAuth, roleForEmail } = require('./auth');
const frontendOrigins = (
  process.env.FRONTEND_ORIGINS || 'http://localhost:4200,http://127.0.0.1:4200'
)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const app = express();
app.disable('x-powered-by');
if (process.env.VERCEL) app.set('trust proxy', 1);
app.use(cors({ origin: frontendOrigins }));
app.use(express.json({ limit: '2mb' }));

const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    fullName: { type: String, required: true },
    role: { type: String, enum: ['admin', 'user'], default: 'user' },
    avatarUrl: String,
    googleId: String,
    passwordHash: { type: String, select: false },
    provider: { type: String, default: 'google' },
    lastLogin: { type: Date, default: Date.now },
    createdAt: { type: Date, default: Date.now },
  },
  { collection: 'user' },
);

const User = mongoose.model('User', userSchema);

// 2. Delegate Schema (Collection 'delegate') - Dữ liệu đại biểu thật từ MongoDB
const Delegate = mongoose.model(
  'Delegate',
  new mongoose.Schema(
    {
      id: { type: String, unique: true, required: true },
      mssv: { type: String, unique: true, required: true },
      fullName: String,
      unit: String,
      email: { type: String, unique: true, sparse: true },
      kind: String,
      gender: { type: String, enum: ['Nam', 'Nữ'] },
      active: Boolean,
      profile: Object,
      submittedAt: Date,
      rsvp: Boolean,
      rsvpAt: Date,
      qr: { type: String, unique: true, sparse: true },
      checkedIn: Boolean,
      arrived: Date,
      notes: String,
      absence: String,
      replaces: String,
      replacedBy: String,
      review: String,
      draft: Object,
    },
    { collection: 'delegate', timestamps: true },
  ).index(
    { id: 1 },
    {
      name: 'unique_delegate_code',
      unique: true,
      collation: require('./roster').idCollation,
    },
  ),
);
const Attempt = mongoose.model(
  'Attempt',
  new mongoose.Schema({
    state: { type: String, unique: true },
    origin: String,
    nonce: String,
    codeVerifier: String,
    expiresAt: { type: Date, expires: 0 },
  }),
);
const sessionSchema = new mongoose.Schema(
  {
    googleAt: Date,
    grantRevision: Number,
    tokenHash: { type: String, required: true, unique: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    expiresAt: { type: Date, required: true, expires: 0 },
  },
  { collection: 'auth_sessions' },
);
const Session = mongoose.model('AuthSession', sessionSchema);
const AdminGrant = mongoose.model(
  'AdminGrant',
  new mongoose.Schema(
    {
      email: { type: String, required: true, unique: true, lowercase: true, trim: true },
      grantedBy: { type: String, required: true },
      owner: Boolean,
      active: Boolean,
      permissions: { type: [String], default: undefined },
      createdAt: { type: Date, default: Date.now },
    },
    { collection: 'admin_grants' },
  ),
);
const {
  router: authRouter,
  requireUser,
  requireAdmin,
} = createAuth({
  User,
  Session,
  AdminGrant,
  Delegate,
  Attempt,
  updateGrant: (action, email, permissions, actor, tokenHash) =>
    mongoose.connection.transaction(async (session) => {
      const touched = await Session.updateOne(
        { tokenHash, expiresAt: { $gt: new Date() } },
        { $inc: { grantRevision: 1 } },
        { session },
      );
      if (!touched.matchedCount)
        throw Object.assign(new Error(), { status: 401, safe: 'Phiên đăng nhập đã hết hạn.' });
      const grant = await AdminGrant.findOne({ email }).session(session);
      const exists = roleForEmail(email, grant) === 'admin';
      if (exists !== (action !== 'create'))
        throw Object.assign(new Error(), {
          status: 409,
          safe: exists ? 'Email này đã có quyền quản trị.' : 'Quyền quản trị đã bị thu hồi.',
        });
      const active = action !== 'delete';
      await AdminGrant.updateOne(
        { email },
        { $set: { active, permissions, grantedBy: actor, createdAt: new Date() } },
        { session, upsert: true },
      );
      if (action !== 'update') {
        const user = await User.findOneAndUpdate(
          { email },
          { $set: { role: active ? 'admin' : 'user' } },
          { session },
        );
        if (user) await Session.deleteMany({ userId: user._id }, { session });
      }
      await mongoose.model('Audit').create(
        [
          {
            time: new Date(),
            actor,
            action: {
              create: 'Cấp quyền quản trị',
              update: 'Phân quyền quản trị',
              delete: 'Thu hồi quyền quản trị',
            }[action],
            detail: [
              email,
              ...permissions.map((k) => require('../src/app/permissions.json')[k]),
            ].join(' · '),
          },
        ],
        { session },
      );
    }),
  config: {
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    redirectUri: process.env.GOOGLE_REDIRECT_URI,
    origins: frontendOrigins,
  },
});

app.use(
  '/api',
  (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  },
  authRouter,
);
require('./congress')(app, { mongoose, Delegate, requireUser, requireAdmin });
app.get('/health', (_, res) =>
  res
    .status(mongoose.connection.readyState === 1 ? 200 : 503)
    .json({ status: mongoose.connection.readyState === 1 ? 'OK' : 'offline' }),
);
app.use((err, req, res, next) => {
  res.status(err.code === 11000 ? 409 : err.status || 503).json({
    message:
      err.code === 11000
        ? 'Mã đại biểu, MSSV hoặc email đã tồn tại.'
        : err.safe || 'Không thể xử lý yêu cầu. Vui lòng kiểm tra kết nối và thử lại.',
  });
});
let connection;
async function connect() {
  if (!connection)
    connection = mongoose
      .connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000, maxPoolSize: 8 })
      .then(() => Promise.all(mongoose.modelNames().map((n) => mongoose.model(n).init())))
      .catch((err) => {
        connection = null;
        throw err;
      });
  return connection;
}
if (require.main === module)
  connect()
    .then(() =>
      app.listen(Number(process.env.PORT) || 5001, () =>
        console.log('MongoDB connected, API ready'),
      ),
    )
    .catch((err) => {
      console.error('MongoDB unavailable', err.name, err.code);
      process.exitCode = 1;
    });
module.exports = { app, connect };
