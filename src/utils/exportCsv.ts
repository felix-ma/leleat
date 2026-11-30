import type { ExportRow } from '../types'
import { downloadBlob } from './download'

const HEADERS = ['日期', '餐次', '菜品', '风险过敏原', '替餐状态', '已确认专属替餐', '待核对候选', '候选来源'] as const

function escapeCsvField(value: string): string {
  // A custom dish name is user input; quoting alone doesn't stop spreadsheet formulas.
  const safe = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/u.test(value) ? `'${value}` : value
  return `"${safe.replace(/"/g, '""')}"`
}

export function exportCsv(rows: ExportRow[], fileBase: string): void {
  const lines = [
    HEADERS.map(escapeCsvField).join(','),
    ...rows.map((row) =>
      [
        row.date,
        row.mealLabel,
        row.dishName,
        row.riskNames,
        row.substituteStatus,
        row.confirmedSubstitute,
        row.candidate,
        row.candidateSource,
      ]
        .map(escapeCsvField)
        .join(','),
    ),
  ]

  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  })

  downloadBlob(blob, `${fileBase}.csv`)
}
