import { fillSteps, type FillOutcome, type StepRules } from "../stepFiller";
import { check, choice, uncheck, type SiteQuestion } from "../questions";
import type { AdapterContext } from "../types";

/**
 * A price or plan list on screen: the quote is showing, so the run stops without touching the
 * page. Read only on a page with no form left to fill, and only as a price next to words a quote
 * page uses ("your quote", or a plan's own Enroll or Select button), not a home page's "as low as
 * $19/mo".
 */
export const QUOTE_SHOWN = /\b(your|here('s| is) your) (quote|price|rate|estimate|premium)s?\b[\s\S]{0,300}\$\s?\d|\$\s?\d[\d,]*(\.\d\d)?\s*(\/|per|a)\s*(mo|month|yr|year)\b[\s\S]{0,300}\b(enroll|select (this )?plan|choose (this )?plan|add to cart|buy (this )?plan)\b/i;

/** Buttons a quote never clicks, whatever its own `next` or `submit` say: buying, binding, enrolling, applying, paying. */
const NEVER = /\b(buy|purchase|bind|enroll|apply|checkout|check out|pay|payment|start (my |your )?(policy|coverage))\b/i;

/** The words quote funnels move between steps with, and the button that shows the price. */
export const QUOTE_NEXT = /^(next|continue|get started|let'?s go|let'?s get started|start (my |your |a )?quote|get (a |my )?quote|next step|save and continue)$/i;
export const QUOTE_SUBMIT = /^((see|get|view|show) (my |your )?(quote|price|prices|rates?|plans?)|see (my )?options|calculate)$/i;

/**
 * A quote's funnel filled from the profile (QuoteAdapter): each step's `next` until the button
 * that shows the price (`submit`), which a real run clicks and a test run stops on; required
 * terms are ticked and marketing boxes unticked as for a sign-up. It stops as soon as a price or
 * plan list shows (QUOTE_SHOWN), and never matches a button that buys, binds, enrolls or applies.
 * A test run also stops on a step with credit or consumer-report wording, or a button that reads as
 * showing the quote (StepRules.quote).
 */
export function fillQuote(ctx: AdapterContext, rules: Partial<StepRules> = {}): Promise<FillOutcome> {
  const next = rules.next ?? QUOTE_NEXT;
  const submit = rules.submit ?? QUOTE_SUBMIT;
  for (const [name, re] of [["next", next], ["submit", submit]] as const) {
    if (["buy now", "purchase", "bind policy", "enroll now", "apply now", "checkout"].some((t) => re.test(t) && NEVER.test(t))) {
      throw new Error(`A quote's ${name} pattern matches a buy, bind, enroll or apply button: ${re.source}`);
    }
  }
  return fillSteps(ctx, { maxSteps: 25, resultsPage: QUOTE_SHOWN, ...rules, next, submit, signUp: true, quote: { ownNext: !!rules.next } });
}

/**
 * Which insurance a multi-product quote asks about: renters insurance for a profile that rents,
 * homeowners for one that owns. Auto is never picked (the captain has no vehicle). For a
 * product list, select or boxes, named "type of insurance", "insurance type" or the like.
 */
export const HOME_OR_RENTERS: SiteQuestion = {
  id: "insuranceProduct",
  ask: [/\b(type of|kind of) insurance\b/i, /\binsurance (type|product)\b/i, /\bselect (your |an )?insurance\b/i, /\bwhat (would you like|do you want|do you need) to (insure|quote)\b/i, /\bproduct\b/i],
  controls: ["select", "radio", "checkbox"],
  answer: (p, f) =>
    f.control === "checkbox"
      ? /\brent/i.test(f.label) ? (p.housingStatus === "rent" ? check() : uncheck()) : /\bhome/i.test(f.label) ? (p.housingStatus === "own" ? check() : uncheck()) : uncheck()
      : choice(p.housingStatus === "own" ? /^home(owners)?\b/i : /^rent(ers)?\b/i),
};
