import type { Cdp } from "../cdp";
import { DEEP } from "../cdp";
import { classify } from "../adapters/questions";
import { fillSteps, scanPage, type PageField } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

/** Answers the cookie banner with "Reject all optional", the choice that shares the least, if it shows. */
async function rejectCookies(cdp: Cdp, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const button = (await scanPage(cdp)).buttons.find((b) => !b.disabled && /^reject all( optional)?$/i.test(b.text));
    if (button) return cdp.click(`[data-pq-id="${button.pqId}"]`);
    await cdp.sleep(250);
  }
}

/** Follows the home page's "Check for offers" (or "Show me loan options") link into the flow: a plain link, not a button. */
async function openFlow(cdp: Cdp): Promise<void> {
  const link = await cdp.evaluate<string | null>(`(() => {
    ${DEEP}
    const a = deepAll("a[href]").find(a => a.getClientRects().length > 0 && /^\\/(prequalification|check-offers\\/requested-amount)\\/?$/.test(new URL(a.href).pathname));
    return a ? (a.dataset.pqId ??= "pq" + Math.random().toString(36).slice(2, 10)) : null;
  })()`);
  if (!link) throw new Error(`OneMain's home page no longer links to "Check for offers"; stopping before entering any data`);
  await cdp.click(`[data-pq-id="${link}"]`);
}

/** The loan amount box, once the flow's first page has rendered (none if it never does). */
async function loanAmount(cdp: Cdp, timeoutMs = 20_000): Promise<PageField | undefined> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const field = (await scanPage(cdp)).fields.find((f) => classify(f)?.id === "loanAmount");
    if (field) return field;
    await cdp.sleep(300);
  }
  return undefined;
}

// OneMain's "Check for offers" prequalification, linked from its home page next to "Looking
// won't impact your credit score" (the hero's "Show me loan options" also says "See options in 5
// minutes. No credit score impact, no obligation."). The run checks that wording on the home
// page and follows the link into the wizard at /check-offers, one question per page, each with
// Continue:
// 1. requested-amount: "How much money do you need?", the user's choice for each application.
// 2. personal-info: first and last name. 3. address: street, Address 2, city, State, ZIP.
// 4. contact: email and phone, and an optional call-or-text consent left unticked.
// 5. monthly-income: "Monthly take-home pay". 6. income-source: "Which best describes you?";
//    "Employed" adds the employer's name and phone, which the profile doesn't hold.
// Pages 7 to 9 were read at their addresses, in the order their Back links give:
// 7. vehicle: "Do you have a car or other vehicle?", not in the profile either.
// 8. identity-verification: date of birth in Month, Day and Year boxes, and the last 4 of the SSN.
// 9. consents: "Almost done!", one checkbox that includes authorizing OneMain to obtain the
//    credit report (left to the user), "Checking for offers won't affect your credit score.",
//    and "Check for Prequalified Offers", which the run never clicks.
// The full application that may follow the offers ends at "Submit loan application" ("may affect
// your credit score"): neither a Continue nor this submit, so the run never acts on it.
export default {
  id: "onemain",
  name: "OneMain Financial",
  startUrl: "https://www.onemainfinancial.com/",
  allowedDomains: ["onemainfinancial.com"],
  // The home page's wording varies between visits; each shows at least one of these.
  softPullPhrases: [
    "no credit score impact, no obligation",
    "looking won't impact your credit score",
    "looking won’t impact your credit score",
    "this won't affect your credit score",
    "this won’t affect your credit score",
  ],
  async fill(ctx) {
    await rejectCookies(ctx.cdp);
    await openFlow(ctx.cdp);
    const amount = await loanAmount(ctx.cdp);
    if (amount && !amount.value) {
      await ctx.handOff("Enter the loan amount you want in the panel, then click Continue in the sidebar.");
    }
    return fillSteps(ctx, {
      next: /^continue$/i,
      submit: /^check for prequalified offers$/i,
      maxSteps: 12, // nine pages today
    });
  },
} satisfies PrequalAdapter;
