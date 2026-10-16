/**
 * The sites this computer's app has listed before, kept in the sidebar's local storage, so the
 * list can badge the ones added since the last visit as New. Nothing of a profile is kept: only
 * site ids, which the site list itself has.
 */

export const SEEN_KEY = "oneprofile.seenSites";

/** The ids listed at earlier visits, or null at the first. */
export function readSeen(storage: Pick<Storage, "getItem">): string[] | null {
  try {
    const value: unknown = JSON.parse(storage.getItem(SEEN_KEY) ?? "null");
    return Array.isArray(value) && value.every((id) => typeof id === "string") ? value : null;
  } catch {
    return null;
  }
}

/**
 * What a list of `ids` makes new against `seen` (null at the first visit, when nothing is new),
 * and what to keep as seen from now on: both. An empty list (a catalog not loaded yet) changes
 * nothing, so it can't make every site new once the catalog loads.
 */
export function newSince(seen: string[] | null, ids: string[]): { fresh: string[]; seen: string[] | null } {
  if (!ids.length) return { fresh: [], seen };
  if (seen === null) return { fresh: [], seen: [...ids] };
  const known = new Set(seen);
  const fresh = ids.filter((id) => !known.has(id));
  return { fresh, seen: fresh.length ? [...seen, ...fresh] : seen };
}

export function writeSeen(storage: Pick<Storage, "setItem">, seen: string[]): void {
  try {
    storage.setItem(SEEN_KEY, JSON.stringify(seen));
  } catch {
    // Storage full or unavailable: the badges are only a hint, and the next visit shows them again.
  }
}
