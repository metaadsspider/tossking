// Download rows as a CSV file that opens in Excel / Google Sheets.
// columns: [['Header', (row) => value], ...]
export function downloadCSV(name, columns, rows) {
  const cell = (v) => {
    let s = String(v ?? '');
    // player-typed text must not run as a spreadsheet formula
    if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const lines = [columns.map(([h]) => cell(h)), ...rows.map((r) => columns.map(([, get]) => cell(get(r))))];
  const blob = new Blob(['\uFEFF' + lines.map((l) => l.join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
