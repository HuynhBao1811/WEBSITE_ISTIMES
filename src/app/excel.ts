import ExcelJS from 'exceljs';
import { headers, columns, entries, statistics, attendance, time } from './roster';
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
export async function download(title: string, rows: any[], config: any, report?: any) {
  const book = new ExcelJS.Workbook();
  function table(name: string, data: any[][]) {
    const s = book.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    s.addRows(data);
    s.eachRow((row) => {
      row.eachCell((cell) => {
        if (cell.text.length > 60) cell.alignment = { wrapText: true, vertical: 'middle' };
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
  }
  if (report)
    table('Thẩm tra', [
      ['Chỉ tiêu', 'Nội dung', 'Số lượng', 'Tỷ lệ'],
      ['Đại hội', config.title],
      ['Nhiệm kỳ', config.term],
      ['Ngày', config.date],
      ['Địa điểm', config.place],
      ['Thời điểm chốt', time(report.time)],
      ['Người chốt', report.actor],
      ['Tổng triệu tập', '', rows.length],
      ...statistics(rows, config).flatMap((g) =>
        g.items.map((v) => [g.label, v.name, v.count, v.percent]),
      ),
    ]);
  table(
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
          ],
          ...rows.map((r) => [
            ...columns.map((k) => r[k]),
            time(r.submittedAt),
            attendance(r, config),
            time(r.arrived),
            r.profile?.dob,
            ...entries.map((e) => {
              const v = r.profile?.[e.key] ?? (e.key === 'gender' ? r.gender : undefined);
              return Array.isArray(v) ? v.join(', ') : v;
            }),
            r.review || 'Theo danh sách',
            r.replaces || '',
          ]),
        ],
  );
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
