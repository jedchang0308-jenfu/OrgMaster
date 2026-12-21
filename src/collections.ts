export function groupBy<T, K>(items: readonly T[], keyOf: (item: T) => K) {
  const groups = new Map<K, T[]>()
  for (const item of items) {
    const key = keyOf(item)
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  }
  return groups
}

// Match Array.find even for legacy data with duplicate IDs.
export function firstById<T extends { id: string }>(items: readonly T[]) {
  const index = new Map<string | null, T>()
  for (const item of items) if (!index.has(item.id)) index.set(item.id, item)
  return index
}
