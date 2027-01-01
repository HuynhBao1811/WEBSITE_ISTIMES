export function attendance(d, c) {
  if (d.replacedBy) return 'Được thay bởi ' + d.replacedBy;
  if (d.kind === 'Dự khuyết' && !d.checkedIn) return 'Chờ thay thế';
  if (!d.checkedIn) return d.absence || 'Chưa đến';
  return c.late && Date.parse(d.arrived || '') > Date.parse(c.date + 'T' + c.late + ':00+07:00')
    ? 'Đến muộn'
    : 'Đã đến';
}
export function ageLabel(d, date) {
  if (!d || !date) return '';
  return +date.slice(0, 4) - Number(d.slice(0, 4)) - Number(date.slice(5) < d.slice(5)) + ' tuổi';
}
export function summarize(rows, config, entries) {
  const groups = [];
  function add(label, counts) {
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
    ['Khai báo', (r) => (r.submittedAt ? 'Đã khai báo' : 'Chưa khai báo')],
    ['Phúc đáp', (r) => rsvpLabel(r.rsvp)],
    ['Điểm danh', (r) => attendance(r, config)],
    ['Chi đoàn', (r) => r.unit],
    ['Loại đại biểu', (r) => r.kind],
    ['Thẩm tra', (r) => r.review || 'Theo danh sách'],
    ['Độ tuổi tại ngày Đại hội', (r) => ageLabel(r.profile?.dob, config.date)],
  ]) {
    const counts = new Map();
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
export function rsvpLabel(value) {
  return value === true ? 'Có tham dự' : value === false ? 'Không tham dự' : 'Chưa phúc đáp';
}
