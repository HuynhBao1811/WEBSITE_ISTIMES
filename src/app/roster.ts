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
export function attendance(d: Row, c: any) {
  if (!d.checkedIn) return d.absence || 'Chưa đến';
  return c.late && Date.parse(d.arrived || '') > Date.parse(c.date + 'T' + c.late + ':00+07:00')
    ? 'Đến muộn'
    : 'Đã đến';
}
export function statistics(rows: Row[], config: any) {
  const groups: { label: string; items: { name: string; count: number; percent: string }[] }[] = [];
  function add(label: string, counts: Map<string, number>) {
    groups.push({
      label,
      items: Array.from(counts, ([name, count]) => ({
        name,
        count,
        percent:
          (rows.length ? (count * 100) / rows.length : 0).toLocaleString('vi-VN', {
            maximumFractionDigits: 2,
          }) + '%',
      })),
    });
  }
  for (const [label, get] of [
    ['Khai báo', (r: Row) => (r.submittedAt ? 'Đã khai báo' : 'Chưa khai báo')],
    ['Điểm danh', (r: Row) => attendance(r, config)],
    ['Chi đoàn', (r: Row) => r.unit],
    ['Loại đại biểu', (r: Row) => r.kind],
    ['Thẩm tra', (r: Row) => r.review || 'Theo danh sách'],
    [
      'Độ tuổi tại ngày Đại hội',
      (r: Row) => {
        const d = r.profile?.['dob'];
        return d
          ? String(
              +config.date.slice(0, 4) -
                Number(d.slice(0, 4)) -
                Number(config.date.slice(5) < d.slice(5)),
            ) + ' tuổi'
          : '';
      },
    ],
  ] as const) {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const v = get(row) || 'Chưa có dữ liệu';
      counts.set(v, (counts.get(v) || 0) + 1);
    }
    add(label, counts);
  }
  for (const { key, label, options } of entries) {
    const counts = new Map(options.map((v) => [v, 0]));
    counts.set('Chưa có dữ liệu', 0);
    for (const r of rows) {
      const v = r.profile?.[key] ?? (key === 'gender' ? r.gender : undefined);
      for (const name of Array.isArray(v) ? v : [v || 'Chưa có dữ liệu'])
        counts.set(name, (counts.get(name) || 0) + 1);
    }
    add(label, counts);
  }
  return groups;
}
export function validate(rows: any[], existing: Row[], manual = false) {
  const errors: string[] = [];
  if (!rows.length || rows.length > 2000) errors.push('Danh sách cần từ 1 đến 2.000 dòng.');
  const sets = (['id', 'mssv', 'email'] as const).map(
    (k) => new Set(existing.map((r) => r[k]?.toLowerCase())),
  );
  rows.forEach((r, i) => {
    if (manual && !['Nam', 'Nữ'].includes(r.gender))
      errors.push('Vui lòng chọn giới tính Nam hoặc Nữ.');
    if (
      !r.fullName ||
      !r.unit ||
      !/^[^\s@]+@st\.uel\.edu\.vn$/i.test(r.email) ||
      !/^K?[a-z0-9_-]+$/i.test(r.mssv) ||
      (!manual && !/^[đa-z0-9_-]+$/i.test(r.id))
    )
      errors.push(
        manual
          ? 'Kiểm tra MSSV, họ tên, Chi đoàn và email UEL.'
          : 'Dòng ' + (i + 2) + ' · Kiểm tra mã, MSSV, họ tên, Chi đoàn và email UEL.',
      );
    ['id', 'mssv', 'email'].forEach((k, j) => {
      if (manual && k === 'id') return;
      const v = r[k].toLowerCase();
      if (sets[j].has(v)) errors.push('Dòng ' + (i + 2) + ' · Trùng ' + r[k]);
      sets[j].add(v);
    });
  });
  return errors;
}
