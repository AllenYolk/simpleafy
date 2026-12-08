import type { RevertedScopeChange, ScopeReconciliation } from "@/lib/agent-turns";

export const OUT_OF_SCOPE_DEFAULT_LIMIT = 5;

/**
 * Matches an automatic out-of-scope reversion for a specific diff unit.
 * Explicit unit-level records take precedence over file-level records.
 */
export function findScopeReversionForUnit(
  reconciliation: ScopeReconciliation | null | undefined,
  fileIndex: number,
  unitId: string,
): RevertedScopeChange | null {
  if (!reconciliation || reconciliation.reverted.length === 0) return null;
  let fileMatch: RevertedScopeChange | null = null;
  for (const item of reconciliation.reverted) {
    if (item.index !== fileIndex) continue;
    if (item.unitId === unitId) return item;
    if (!item.unitId && fileMatch === null) fileMatch = item;
  }
  return fileMatch;
}
