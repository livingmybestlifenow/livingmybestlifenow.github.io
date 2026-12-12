import { voiceLabel } from './logic'
import type { Area, Statement } from './types'
import { formatWhen } from './format'

function cell(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replaceAll('"', '""')}"`
  return value
}

export function statementsToCsv(areas: Area[], statements: Statement[]): string {
  const areaName = new Map(areas.map((area) => [area.id, area.name]))
  const header = ['area', 'statement', 'voice', 'created', 'updated', 'earlier_wordings', 'statement_id']
  const lines = [header.join(',')]
  const ordered = statements.slice().sort((a, b) => {
    const area = (areas.find((item) => item.id === a.areaId)?.order ?? 0) - (areas.find((item) => item.id === b.areaId)?.order ?? 0)
    if (area !== 0) return area
    return a.order - b.order
  })
  for (const statement of ordered) {
    const earlier = statement.versions.map((version) => `${formatWhen(version.at)}: ${version.text}`).join(' | ')
    lines.push(
      [
        cell(areaName.get(statement.areaId) ?? ''),
        cell(statement.text),
        cell(voiceLabel(statement)),
        cell(formatWhen(statement.createdAt)),
        cell(formatWhen(statement.updatedAt)),
        cell(earlier),
        cell(statement.id),
      ].join(','),
    )
  }
  return `${lines.join('\n')}\n`
}

export function csvFilename(now = new Date()): string {
  const stamp = now.toISOString().slice(0, 10)
  return `intentjot-statements-${stamp}.csv`
}
