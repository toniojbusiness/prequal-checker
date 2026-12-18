import type { Cdp } from "../../cdp";
import { fillRateCheck } from "../../adapters/kit/rateCheck";
import { classify } from "../../adapters/questions";
import { scanPage, type PageField } from "../../adapters/stepFiller";
import type { PrequalAdapter } from "../../adapters/types";

/** The loan amount and purpose boxes on the first page, once it has rendered (none if it never does). */
async function loanChoices(cdp: Cdp, timeoutMs = 15_000): Promise<PageField[]> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const fields = (await scanPage(cdp)).fields.filter((f) => ["loanAmount", "loanPurpose"].includes(classify(f)?.id ?? ""));
    if (fields.length) return fields;
    await cdp.sleep(300);
  }
  return [];
}

/**
 * The footnote under every step of the funnel: "* When you check your rate and review loan offers,
 * we perform a soft inquiry on your credit report, which won't impact your credit score. Soft
 * inquiries can only be seen by you. When your loan is funded, we perform a hard inquiry on your
 * credit report, which may impact your credit score and can be viewed by third parties."
 */
const FOOTNOTE = /^(\* ?)?When you check your rate and review loan offers, we perform a soft inquiry on your credit report, which won['’]t impact your credit score\.$|^Soft inquiries can only be seen by you\.$|^When your loan is funded, we perform a hard inquiry on your credit report, which may impact your credit score and can be viewed by third parties\.$/;

/**
 * Upgrade's "check your rate" funnel for a personal loan, which Upgrade runs under its own name
 * and as Universal Credit (`host`, where it is at /funnel/personal-information-1). Three steps:
 * 1. "Let's get started with some basic information": loan amount and purpose, name, home
 *    address (a Google lookup), date of birth, and the phone number in three boxes; Continue.
 * 2. Annual income, and optional additional income; Continue.
 * 3. "Last step before you get your rate": create an account (email and password), tick the
 *    agreements, and "Check Your Rate", the soft pull, which the run never clicks.
 * The amount and purpose are the user's choice for each application, so the run asks for them
 * where the profile has none. The rate check is a soft inquiry by the lender's own words
 * (FOOTNOTE, under each step), and the same footnote says a hard inquiry follows once a loan is
 * funded, so it is a review-only rate check (PrequalAdapter.reviewOnly): filled for the user to
 * review and submit, never submitted by the app. Upgrade's own was removed in 2026-11, as no YOLO
 * run could ever submit it, and is back as one.
 */
export function upgradeRateCheck(id: string, name: string, host: string): PrequalAdapter {
  return {
    id,
    name,
    startUrl: `https://${host}/funnel/personal-information-1`,
    allowedDomains: [host.replace(/^www\./, "")],
    // Page 1 shows the first (curly quote) under Continue and the second in its footnote.
    softPullPhrases: ["won’t impact your credit score", "won't impact your credit score"],
    reviewOnly: true,
    async fill(ctx) {
      const choices = await loanChoices(ctx.cdp);
      // The profile's amount and purpose go in as the page is filled; without them, the user picks.
      if (choices.some((f) => !f.value) && (!ctx.profile.loanAmount || !ctx.profile.loanPurpose)) {
        await ctx.handOff("Enter the loan amount and purpose you want in the panel, then click Continue in the sidebar.");
      }
      return fillRateCheck(ctx, {
        next: /^continue$/i,
        // The final step's button, which is never clicked.
        submit: /^check your rate$/i,
        standingNotice: FOOTNOTE,
        maxSteps: 6,
      });
    },
  };
}
