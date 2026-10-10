import type { Cdp } from "../cdp";
import { classify } from "../adapters/questions";
import { fillSteps, scanPage, type PageField } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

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

// Upgrade's own "check your rate" funnel (the one its personal-loans page sends some visitors
// to, with the amount and purpose already in the address). Three steps:
// 1. "Let's get started with some basic information": loan amount and purpose, name, home
//    address (a Google lookup), date of birth, and the phone number in three boxes; Continue.
// 2. Annual income, and optional additional income; Continue.
// 3. "Last step before you get your rate": create an account (email and password), tick the
//    agreements, and "Check Your Rate", the soft pull, which the run never clicks.
// The amount and purpose are the user's choice for each application, so the run asks for them.
export default {
  id: "upgrade-loan",
  name: "Upgrade Personal Loan",
  startUrl: "https://www.upgrade.com/funnel/personal-information-1",
  allowedDomains: ["upgrade.com"],
  // Page 1 shows the first (curly quote) under Continue and the second in its footnote.
  softPullPhrases: ["won’t impact your credit score", "won't impact your credit score"],
  async fill(ctx) {
    const choices = await loanChoices(ctx.cdp);
    // The profile's amount and purpose go in as the page is filled; without them, the user picks.
    if (choices.some((f) => !f.value) && (!ctx.profile.loanAmount || !ctx.profile.loanPurpose)) {
      await ctx.handOff("Enter the loan amount and purpose you want in the panel, then click Continue in the sidebar.");
    }
    return fillSteps(ctx, {
      next: /^continue$/i,
      // The final step's button. Should another step ever show one, the run stops there too.
      submit: /^check your rate$/i,
      maxSteps: 6,
    });
  },
} satisfies PrequalAdapter;
