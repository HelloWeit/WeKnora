import type { RegionKey } from '../config/runtimeConfig'
import type { TimelineEntry } from '../derivation/types'
import { matchConfirmedRegion } from './regionMatcher'

function isRentalWithdrawalIntent(text: string): boolean {
  return /(租房|租住)/.test(text) && /(提取|取出|取.*公积金|公积金.*取)/.test(text)
}

/**
 * Structural policy evidence for the demo review gate.
 *
 * A current-region policy_reference is authoritative. The fallback covers the
 * real Embed case where the Agent returns policy正文 but no reference array:
 * an explicitly confirmed Xi'an fund region, followed by a citizen rental-
 * withdrawal statement, followed by an assistant answer. It never parses the
 * assistant's natural-language meaning.
 */
export function hasPolicyResponseEvidence(entries: TimelineEntry[], region: RegionKey | null): boolean {
  if (region == null) return false

  if (
    entries.some(
      (entry) =>
        entry.kind === 'policy_reference' &&
        entry.items.length > 0 &&
        entry.region === region,
    )
  ) {
    return true
  }

  if (region !== 'xian') return false

  let regionConfirmed = false
  let rentalIntentIndex = -1
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]
    if (entry.kind !== 'user_message') continue
    if (matchConfirmedRegion(entry.content) === region) regionConfirmed = true
    if (regionConfirmed && isRentalWithdrawalIntent(entry.content)) rentalIntentIndex = index
  }

  if (rentalIntentIndex < 0) return false
  return entries.slice(rentalIntentIndex + 1).some((entry) => entry.kind === 'assistant_text')
}
