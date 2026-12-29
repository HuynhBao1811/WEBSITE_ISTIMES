const crypto = require('node:crypto');
const scrypt = require('node:util').promisify(crypto.scrypt);
const { rateLimit } = require('express-rate-limit');
const derive = (password, salt) =>
  scrypt(password, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 });
module.exports = (
  router,
  { User, Session, Delegate, allowed, effectiveRole, requireUser, hash },
) => {
  const limit = rateLimit({
    windowMs: 60000,
    limit: 12,
    message: { message: 'Quá nhiều yêu cầu. Vui lòng thử lại sau một phút.' },
  });
  router.post('/auth/password', requireUser, limit, async (req, res, next) => {
    try {
      if (!req.googleAt || Date.now() - req.googleAt.getTime() > 600000)
        return res
          .status(403)
          .json({
            message:
              'Vui lòng đăng nhập lại bằng Google trong vòng 10 phút trước khi đặt mật khẩu.',
          });
      const p = req.body?.password;
      if (typeof p !== 'string' || p.length < 12 || p.length > 128)
        return res.status(400).json({ message: 'Mật khẩu cần từ 12 đến 128 ký tự.' });
      const salt = crypto.randomBytes(24).toString('hex');
      await User.updateOne(
        { _id: req.authUser.id },
        { passwordHash: salt + ':' + (await derive(p, salt)).toString('hex') },
      );
      await Session.deleteMany({ userId: req.authUser.id, tokenHash: { $ne: req.authTokenHash } });
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });
  router.post('/auth/login', limit, async (req, res, next) => {
    try {
      const login = String(req.body?.username || '')
        .trim()
        .toLowerCase();
      const password = req.body?.password;
      const fail = () =>
        res
          .status(401)
          .json({ message: 'Thông tin đăng nhập chưa đúng. Lần đầu vui lòng dùng Google UEL.' });
      if (!login || typeof password !== 'string' || password.length > 128) return fail();
      const email = login.includes('@')
        ? login
        : (await Delegate.findOne({ mssv: login.toUpperCase(), active: { $ne: false } }))?.email;
      const user = email && (await User.findOne({ email }).select('+passwordHash'));
      const [salt, key] = (user?.passwordHash || 'missing:').split(':');
      const attempt = await derive(password, salt);
      if (
        !key ||
        !crypto.timingSafeEqual(attempt, Buffer.from(key, 'hex')) ||
        !(await allowed(email, await effectiveRole(email)))
      )
        return fail();
      const token = crypto.randomBytes(32).toString('hex');
      await Session.create({
        tokenHash: hash(token),
        userId: user._id,
        expiresAt: new Date(Date.now() + 7 * 86400000),
      });
      res.json({ token });
    } catch (e) {
      next(e);
    }
  });
};
