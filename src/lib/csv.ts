/** Quotes every cell, and stops spreadsheet programs running a cell as a formula. */
function cell(value: unknown) {
  let text = value == null ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(text) && Number.isNaN(Number(text))) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function downloadCsv(fileName: string, rows: unknown[][]) {
  // The BOM makes Excel read the file as UTF-8.
  const blob = new Blob(['﻿' + rows.map((row) => row.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}
