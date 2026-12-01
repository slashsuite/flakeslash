/**
 * Runs `step` on each item in turn, one at a time, the next only once the last has settled. A step that
 * resolves `false` stops the walk there. Resolves `true` when every item was stepped, `false` when one stopped it.
 */
export async function inOrder<T>(
  items: readonly T[],
  step: (item: T, index: number) => Promise<boolean>,
  from = 0,
): Promise<boolean> {
  if (from >= items.length) return true;
  const item = items[from];
  if (item === undefined) return inOrder(items, step, from + 1);
  if (!(await step(item, from))) return false;
  return inOrder(items, step, from + 1);
}
