/** Pure list operations for the ranking form (plan 06, 3.3). */

/** Append `id` once. */
export function addToOrder(order: readonly string[], id: string): string[] {
  return order.includes(id) ? [...order] : [...order, id];
}

export function removeFromOrder(order: readonly string[], id: string): string[] {
  return order.filter((x) => x !== id);
}

/** Move the item at `from` to index `to` (clamped). Same order when out of range or unchanged. */
export function move(order: readonly string[], from: number, to: number): string[] {
  const out = [...order];
  if (from < 0 || from >= out.length) return out;
  const t = Math.max(0, Math.min(out.length - 1, to));
  if (t === from) return out;
  const [x] = out.splice(from, 1);
  out.splice(t, 0, x!);
  return out;
}

/**
 * Target index for a dragged row whose center is at `y`, given the midpoints of the
 * other rows (top to bottom): the number of other rows above it.
 */
export function indexFromY(y: number, otherMids: readonly number[]): number {
  let i = 0;
  for (const m of otherMids) if (y > m) i++;
  return i;
}
