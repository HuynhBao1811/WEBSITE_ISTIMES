const limit = 80;
const kinds = ['Đương nhiên', 'Chỉ định', 'Chính thức', 'Dự khuyết'];
function canonicalKind(value) {
  const normalized = (value || '')
    .trim()
    .replace(/^đại biểu +/i, '')
    .toLowerCase();
  return kinds.find((k) => k.toLowerCase() === normalized);
}
function summoned(d) {
  return (
    !d.replacedBy &&
    (canonicalKind(d.kind) === 'Dự khuyết' ? !!d.replaces : !!canonicalKind(d.kind))
  );
}

// Translate old labels on read, without modifying submitted forms or frozen reports.
const labels = require('../src/app/fields.json').achievements;
const aliases = new Map([
  ['BTV Thành Đoàn TP.HCM', labels[4]],
  ['Bằng khen Trung ương Đoàn', labels[5]],
  ['Giải thưởng học thuật', labels[7]],
  ['Văn thể mỹ', labels[8]],
]);
function normalizeAchievements(p) {
  if (Array.isArray(p?.achievements)) {
    p.achievements = [...new Set(p.achievements.map((v) => aliases.get(v) || v))];
  }
}
module.exports = { limit, kinds, canonicalKind, summoned, normalizeAchievements };
