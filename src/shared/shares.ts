/**
 * Sharing the computer's Sites at once between the profiles of a YOLO run of several at once
 * (docs/multi-profile-runs.md): the sidebar's confirmation, a scheduled run and the main process's
 * check of a start all split and fit them the same way.
 */

/**
 * The computer's Sites at once, `total`, split evenly between `profiles` profiles: 8 as 4 and 4, 7
 * as 4 and 3, each at least 1. A run of several profiles at once starts with this split.
 */
export function splitShares(total: number, profiles: number): number[] {
  const n = Math.max(1, profiles);
  const each = Math.floor(Math.max(total, n) / n);
  const more = Math.max(total, n) - each * n;
  return Array.from({ length: n }, (_, i) => each + (i < more ? 1 : 0));
}

/** Sites at once `shares` made to add up to no more than `max`, the largest lowered first, each at least 1. */
export function fitShares(shares: readonly number[], max: number): number[] {
  const fitted = shares.map((n) => Math.max(1, Math.min(n, max)));
  for (let over = fitted.reduce((a, b) => a + b, 0) - max; over > 0; over--) {
    const most = fitted.indexOf(Math.max(...fitted));
    if (fitted[most]! <= 1) break;
    fitted[most]!--;
  }
  return fitted;
}
