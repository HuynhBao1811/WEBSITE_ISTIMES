import { summarize } from './statistics.mjs';
export { attendance } from './statistics.mjs';
import fields from './fields.json';
export const entries = Object.entries(fields).map(([key, [label, ...options]]) => ({
  key,
  label,
  options,
}));
export const columns = ['id', 'mssv', 'fullName', 'unit', 'email', 'kind'];
export const headers = ['Mã ĐB', 'MSSV', 'Họ và tên', 'Chi đoàn', 'Email UEL', 'Loại đại biểu'];
export const emptyRow = () => ({
  id: '',
  mssv: '',
  fullName: '',
  unit: '',
  email: '',
  kind: 'Chính thức',
  gender: '',
});
export type Row = ReturnType<typeof emptyRow> & {
  profile?: Record<string, any>;
  submittedAt?: string;
  checkedIn?: boolean;
  arrived?: string;
  review?: string;
  absence?: string;
};
export const time = (d: string) =>
  d ? new Date(d).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—';
export function statistics(rows: Row[], config: any) {
  return summarize(rows, config, entries);
}
export function validate(rows: any[], existing: Row[], manual = false) {
  const errors: string[] = [];
  if (!rows.length || rows.length > 2000) errors.push('Danh sách cần từ 1 đến 2.000 dòng.');
  const sets = (['id', 'mssv', 'email'] as const).map(
    (k) => new Set(existing.map((r) => r[k]?.toLowerCase())),
  );
  rows.forEach((r, i) => {
    if (manual && r.gender && !['Nam', 'Nữ'].includes(r.gender))
      errors.push('Vui lòng chọn giới tính Nam hoặc Nữ.');
    if (
      (!r.email && !r.mssv) ||
      (r.email && !/^[^\s@]+@st\.uel\.edu\.vn$/i.test(r.email)) ||
      (r.mssv && !/^[a-z0-9_-]{1,32}$/i.test(r.mssv)) ||
      (!manual && r.id && !/^[đa-z0-9_-]{1,32}$/i.test(r.id))
    )
      errors.push(
        manual
          ? 'Cần ít nhất MSSV hoặc email UEL hợp lệ.'
          : 'Dòng ' + (i + 2) + ' · Kiểm tra mã, MSSV, họ tên, Chi đoàn và email UEL.',
      );
    ['id', 'mssv', 'email'].forEach((k, j) => {
      if (!r[k] || (k === 'id' && manual)) return;
      const v = r[k].toLowerCase();
      if (sets[j].has(v)) errors.push('Dòng ' + (i + 2) + ' · Trùng ' + r[k]);
      sets[j].add(v);
    });
  });
  return errors;
}
