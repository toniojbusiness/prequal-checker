/**
 * A hand-off's clause that says to click the sidebar's Continue, and the hand-off without it, for
 * where there is no Continue to click: a YOLO run's parked site (parkedReason) or the paired phone
 * (src/main/phone/remote.ts). Shared with the translation test, which asks each hand-off's form
 * without the clause of every language too (beforeContinue of its English).
 */

/** The end of a hand-off that tells the user to click the sidebar's Continue, with whatever comes after it. */
export const CLICK_CONTINUE = /click Continue(?: in the sidebar| here)?(?: once it shows)?(?:, and I'll click "[^"]*")?\.$/;

/**
 * A hand-off's reason without its clause that says to click the sidebar's Continue (from the last
 * ", then", "; " or ". " before it), ending in a full stop: for where there is no Continue to
 * click, a YOLO run's parked site (parkedReason) or the paired phone (src/main/phone/remote.ts).
 */
export function beforeContinue(reason: string): string {
  const text = reason.trim();
  const match = CLICK_CONTINUE.exec(text);
  let kept = text;
  if (match) {
    const before = text.slice(0, match.index);
    const cut = Math.max(before.lastIndexOf(", then "), before.lastIndexOf("; "), before.lastIndexOf(". ") + 1);
    kept = cut > 0 ? before.slice(0, cut).trimEnd() : "";
  }
  if (kept && !/[.!?]$/.test(kept)) kept += ".";
  return kept;
}


/** A hand-off's form without its clause to click Continue, or null where it has no such clause (the translation test asks each one's). */
export function withoutContinue(reason: string): string | null {
  return CLICK_CONTINUE.test(reason.trim()) ? beforeContinue(reason) : null;
}
