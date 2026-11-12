import assert from "node:assert/strict";
import { test } from "node:test";
import { TRANSLATED, type Translated } from "../src/shared/i18n";
import { DESKTOP_CATALOGS } from "../src/shared/locales";

/**
 * The sidebar's tight spots, where a label can't wrap and the sidebar (360px wide) doesn't grow:
 * each language's words must fit them as the English does. Widths are estimated from the system
 * font's letter widths (in em), close enough to catch a label that runs past its box; a component
 * is each label's room, or the room its labels share in one row.
 */

/** About how wide `text` is, in px, at `size` px in the app's font (SF Pro on a Mac, Segoe UI on Windows). */
function width(text: string, size: number, bold = true): number {
  let em = 0;
  for (const char of text) {
    const base = char.normalize("NFD")[0]!;
    if (/[　-鿿＀-￯]/.test(char)) em += 1;
    else if (/[가-힯]/.test(char)) em += 0.92;
    else if (base === " ") em += 0.27;
    else if (/[iljtfrI.,:;'!|()[\]{}·]/.test(base)) em += 0.3;
    else if (/[mwMWшщжюымфШЩЖЮМФ]/.test(base)) em += 0.82;
    else if (/[A-ZА-ЯЁ]/.test(base)) em += 0.68;
    else if (/[0-9]/.test(base)) em += 0.6;
    else if (/[а-яё]/.test(base)) em += 0.57;
    else em += 0.55;
  }
  return em * size * (bold ? 1.03 : 1);
}

interface Spot {
  name: string;
  size: number;
  /** The labels that share a row; each alone where `each`. */
  labels: string[];
  room: number;
  each?: boolean;
  /** Only the English need fit: the app makes room where a language's don't (wrapping them). */
  english?: boolean;
}

// The card's inside: 360px less the sidebar's padding (16px and 8px) and the card's (14px a side).
const CARD = 360 - 24 - 28;

const SPOTS: Spot[] = [
  // Six status chips in one row, each its border and padding (6px) and the gaps (4px) between: the
  // English, at least (the app sets a language's three to a row where they don't fit).
  { name: "status chips", english: true, size: 11, labels: ["All", "Not run", "Needs you", "Failed", "Done", "Skipped"], room: CARD - 6 * 6 - 5 * 4 },
  // ...where they don't fit six to a row, three to a row: each a third of the row.
  { name: "status chips, three to a row", size: 11, each: true, labels: ["All", "Not run", "Needs you", "Failed", "Done", "Skipped"], room: (CARD - 2 * 4) / 3 - 6 },
  // The section tabs: where a language's names don't fit beside their counts, the app stacks each
  // count under its name and then sets the names a size smaller (12px), each tab 4px of padding a
  // side, inside the bar's border and padding (6px), 2px apart. Each language must fit that.
  // Five, with Hard pull: the English on one row; a language whose names don't fit it, on two rows,
  // each tab a third of a row at most.
  { name: "five section tabs", english: true, size: 12, labels: ["Prequal", "Hard pull", "Sign-ups", "Simple", "Quotes"], room: CARD - 6 - 5 * 8 - 4 * 2 },
  { name: "five section tabs, on two rows", size: 12, each: true, labels: ["Prequal", "Hard pull", "Sign-ups", "Simple", "Quotes"], room: (CARD - 6 - 2 * 2) / 3 - 8 },
  { name: "four section tabs", size: 12, labels: ["Prequal", "Sign-ups", "Simple", "Quotes"], room: CARD - 6 - 4 * 8 - 3 * 2 },
  { name: "three section tabs", size: 12, labels: ["Prequal", "Sign-ups", "Simple"], room: CARD - 6 - 3 * 8 - 2 * 2 },
  { name: "three section tabs, with Quotes", size: 12, labels: ["Prequal", "Sign-ups", "Quotes"], room: CARD - 6 - 3 * 8 - 2 * 2 },
  { name: "two section tabs", size: 12, labels: ["Prequalification", "Sign-ups"], room: CARD - 6 - 2 * 8 - 2 },
  // A site row's pill, beside the site's name (which shortens) and when it last ran: at most a third of the row.
  {
    name: "a site row's pill",
    size: 11,
    each: true,
    labels: ["Not run", "Running", "Needs you", "Ready to submit", "Results shown", "Submitted", "Stopped", "Failed", "Skipped", "Needs SSN", "Marked done", "Account exists", "Account made", "Offers shown", "Approved", "Declined", "No decision"],
    room: CARD / 2.2 - 16,
  },
  // A row's Run button grows to its word (6px of padding a side), past its 54px only so far that the site's name keeps its room.
  { name: "a site row's Run button", size: 13, labels: ["Run"], room: 66 - 2 * 6 - 2 },
  // A waiting row's own buttons, on their own line under it: Reload, Skip and Continue (each 14px of padding a side, 6px apart).
  { name: "a waiting row's buttons", size: 13, labels: ["Reload", "Skip", "Continue"], room: CARD - 16 - 3 * 28 - 2 * 6, english: true },
  // ...which go onto a second line where a language's don't fit one.
  { name: "a waiting row's button", size: 13, each: true, labels: ["Reload", "Skip", "Continue"], room: CARD - 16 - 28 },
];

const say = (english: string, language: Translated): string => {
  for (const catalog of DESKTOP_CATALOGS) {
    const value = (catalog as Record<string, Record<Translated, string | { other: string }>>)[english]?.[language];
    if (value) return typeof value === "string" ? value : value.other;
  }
  return english;
};

test("the English the fit is measured by fits each spot", () => {
  for (const spot of SPOTS) {
    const widths = spot.labels.map((label) => width(label, spot.size));
    assert.ok(spot.each ? Math.max(...widths) <= spot.room : widths.reduce((a, b) => a + b) <= spot.room, `${spot.name}: the English doesn't fit`);
  }
});

test("each language's labels fit the sidebar's tight spots", () => {
  const over: string[] = [];
  for (const language of TRANSLATED) {
    for (const spot of SPOTS.filter((s) => !s.english)) {
      const said = spot.labels.map((label) => say(label, language));
      const widths = said.map((label) => width(label, spot.size));
      const used = spot.each ? Math.max(...widths) : widths.reduce((a, b) => a + b);
      if (used > spot.room) over.push(`${language}: ${spot.name}: ${Math.round(used)}px of ${Math.round(spot.room)}px (${said.join(" · ")})`);
    }
  }
  assert.deepEqual(over, []);
});
