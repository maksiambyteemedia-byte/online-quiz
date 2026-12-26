export type BatchChoice = { id: string; label: string };

/** Batch names for a list; the code is added only where two batches share a name. */
export function batchChoices(groups: readonly { id: string; name: string; code: string }[]) {
  return groups.map<BatchChoice>((g) => ({
    id: g.id,
    label: groups.some((o) => o.id !== g.id && o.name === g.name)
      ? `${g.name} (${g.code})`
      : g.name,
  }));
}
