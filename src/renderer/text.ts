/**
 * Parts of a summary line joined with " · ", each kept whole on its line and each dot kept with
 * the part before it: a narrow card wraps only after a dot, never inside "31 need you" nor before
 * a dot that would start a line. The first part (a sentence of its own) may wrap.
 */
export function tally(parts: string[]): string {
  const [first = "", ...rest] = parts;
  return [first, ...rest.map((part) => part.replace(/ /g, "\u00a0"))].join("\u00a0· ");
}
