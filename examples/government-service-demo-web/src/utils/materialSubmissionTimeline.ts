import type { TimelineEntry, UserMessageEntry } from '../derivation/types'
import type { MaterialSubmissionRecord } from '../types/materialWorkflow'

const MATERIAL_CHECK_PREFIXES = [
  '【审核人员操作：核验材料】',
  '【审核人员操作：材料核验（异常重试）】',
]

function isMaterialCheckBoundary(entry: TimelineEntry): boolean {
  if (entry.kind === 'mcp_card' && entry.cardType === 'material_check') return true
  return entry.kind === 'user_message' && MATERIAL_CHECK_PREFIXES.some((prefix) => entry.content.startsWith(prefix))
}

/**
 * Inserts the frontend-only citizen material submission into the visible
 * timeline. It stays immediately before the first material-check operation
 * after later Agent turns arrive, instead of drifting below the result card.
 */
export function mergeMaterialSubmissionRecord(
  entries: TimelineEntry[],
  record: MaterialSubmissionRecord | null,
): TimelineEntry[] {
  if (record == null) return entries
  if (entries.some((entry) => entry.kind === 'user_message' && entry.content === record.displayText)) return entries

  const localEntry: UserMessageEntry = {
    kind: 'user_message',
    entryId: `local-material-submission-${record.submittedAt}`,
    content: record.displayText,
  }
  const boundaryIndex = entries.findIndex(isMaterialCheckBoundary)
  if (boundaryIndex < 0) return [...entries, localEntry]

  return [...entries.slice(0, boundaryIndex), localEntry, ...entries.slice(boundaryIndex)]
}
