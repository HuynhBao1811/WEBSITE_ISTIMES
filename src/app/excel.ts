import ExcelJS from 'exceljs';
import { headers, columns, entries, attendance, time } from './roster';
import { ageLabel, rsvpLabel } from './statistics.mjs';
import template from './report-template.json';
export async function parse(file: File) {
  if (!file || file.size > 5e6) throw Error('Chọn tệp .xlsx dưới 5 MB.');
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await file.arrayBuffer());
  const sheet = book.worksheets[0];
  if (!sheet || sheet.rowCount > 2001) throw Error('Chọn bảng tính tối đa 2.000 đại biểu.');
  const titles = Array.from({ length: sheet.columnCount }, (_, i) =>
    sheet
      .getRow(1)
      .getCell(i + 1)
      .text.trim()
      .toLowerCase(),
  );
  const indexes = headers.map((h) => titles.indexOf(h.toLowerCase()) + 1);
  if (indexes.slice(0, 5).includes(0)) throw Error('Thiếu cột. Hãy sử dụng tệp Excel mẫu.');
  return Array.from({ length: sheet.rowCount - 1 }, (_, i) =>
    Object.fromEntries(
      columns.map((k, j) => [
        k,
        indexes[j]
          ? sheet
              .getRow(i + 2)
              .getCell(indexes[j])
              .text.trim()
          : 'Chính thức',
      ]),
    ),
  );
}
// Layout and styles from the supplied Thẩm tra worksheet, without personal data.
function renderReport(
  sheet: ExcelJS.Worksheet,
  source: ExcelJS.Worksheet,
  config: any,
  report: any,
) {
  sheet.pageSetup = {
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printTitlesRow: '1:1',
  };
  template.widths.forEach((width, i) => (sheet.getColumn(i + 1).width = width));
  const total = source.rowCount - 1;
  const range = (col: string) => "'Đại biểu'!$" + col + '$2:$' + col + '$' + Math.max(2, total + 1);
  function add(style: number, values: any[]) {
    const row = sheet.addRow(values);
    const design = template.design[style];
    row.height = design.height;
    design.ids.forEach(
      (id, i) =>
        (row.getCell(i + 1).style = structuredClone(template.styles[id]) as Partial<ExcelJS.Style>),
    );
    return row;
  }
  function ratio(i: number, count: number) {
    return { formula: 'IF($C$8=0,0,C' + i + '/$C$8)', result: total ? count / total : 0 };
  }
  const info = [
    '',
    config.title,
    config.term,
    config.date,
    config.place,
    time(report.time),
    report.actor,
  ];
  template.meta.forEach(({ label, style }, i) => {
    const row = add(
      style,
      i === 0
        ? template.header
        : i === 7
          ? [label, '', { formula: 'COUNTA(' + range('A') + ')', result: total }, ratio(8, total)]
          : [label, info[i]],
    );
    if (i > 0 && i < 7 && String(info[i] || '').length > 65) {
      row.height = 36;
      row.getCell(2).alignment = { wrapText: true, vertical: 'middle' };
    }
  });
  for (const group of template.groups) {
    const index = source.columns.findIndex((c) => c.values?.[1] === group.label);
    if (index < 0) throw Error('Thiếu cột ' + group.label);
    const column = source.getColumn(index + 1);
    const multi = group.label === 'Thành tích và danh hiệu';
    const counts = new Map(group.items.map((item) => [item.name, 0]));
    column.eachCell((cell, i) => {
      if (i === 1) return;
      for (const name of multi ? cell.text.split('\n') : [cell.text])
        counts.set(name, (counts.get(name) || 0) + 1);
    });
    const start = sheet.rowCount + 1;
    for (const [name, count] of counts) {
      const i = sheet.rowCount + 1;
      const criteria = multi ? '"*"&B' + i + '&"*"' : 'B' + i;
      const style = group.items.find((item) => item.name === name)?.style ?? group.items[0].style;
      add(style, [
        i === start ? group.label : null,
        name,
        { formula: 'COUNTIF(' + range(column.letter) + ',' + criteria + ')', result: count },
        ratio(i, count),
      ]);
    }
    if (sheet.rowCount > start) sheet.mergeCells(start, 1, sheet.rowCount, 1);
  }
  const list = sheet.workbook.addWorksheet('DanhMuc', { state: 'hidden' });
  ['Chi đoàn', 'Điểm danh', 'Loại đại biểu'].forEach((label, i) => {
    const items = template.groups.find((g) => g.label === label)!.items.map((item) => item.name);
    list.getColumn(i + 1).values = ['Tất cả', ...(i === 0 ? items.sort() : items)];
  });
}
export async function download(title: string, rows: any[], config: any, report?: any) {
  const book = new ExcelJS.Workbook();
  function table(name: string, data: any[][]) {
    const s = book.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    s.addRows(data);
    s.eachRow((row) => {
      row.eachCell((cell) => {
        if (cell.text.length > 60 || cell.text.includes('\n'))
          cell.alignment = { wrapText: true, vertical: 'middle' };
      });
    });
    s.columns.forEach(
      (c, i) =>
        (c.width = Math.min(68, Math.max(16, ...data.map((r) => String(r[i] ?? '').length + 5)))),
    );
    s.getRow(1).eachCell((c) => {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF144E8C' } };
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    });
    s.getRow(1).height = 26;
    return s;
  }
  const summary = report
    ? book.addWorksheet('Thẩm tra', { views: [{ state: 'frozen', ySplit: 1 }] })
    : null;
  const source = table(
    'Đại biểu',
    title === 'Mau-dai-bieu'
      ? [headers]
      : [
          [
            ...headers,
            'Khai báo',
            'Điểm danh',
            'Thời gian',
            'Ngày sinh',
            ...entries.map((e) => e.label),
            'Thẩm tra',
            'Thay cho mã ĐB',
            'Phúc đáp',
            'Thời điểm phúc đáp',
            ...(report
              ? ['Độ tuổi tại ngày Đại hội', 'Thời điểm khai báo', 'Chi tiết điểm danh']
              : []),
          ],
          ...rows.map((r) => [
            ...columns.map((k) => (report && k === 'unit' && !r[k] ? 'Chưa có dữ liệu' : r[k])),
            report ? (r.submittedAt ? 'Đã khai báo' : 'Chưa khai báo') : time(r.submittedAt),
            report ? (r.checkedIn ? 'Đã đến' : 'Chưa đến') : attendance(r, config),
            time(r.arrived),
            r.profile?.dob,
            ...entries.map((e) => {
              const v = r.profile?.[e.key] ?? (e.key === 'gender' ? r.gender : undefined);
              if (report)
                return Array.isArray(v) ? v.join('\n') || 'Không có' : v || 'Chưa có dữ liệu';
              return Array.isArray(v) ? v.join(', ') : v;
            }),
            r.review || 'Theo danh sách',
            r.replaces || '',
            rsvpLabel(r.rsvp),
            time(r.rsvpAt),
            ...(report
              ? [
                  ageLabel(r.profile?.dob, config.date) || 'Chưa có dữ liệu',
                  time(r.submittedAt),
                  attendance(r, config),
                ]
              : []),
          ]),
        ],
  );
  if (summary) renderReport(summary, source, config, report);
  const url = URL.createObjectURL(
    new Blob([await book.xlsx.writeBuffer()], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = title + '.xlsx';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
