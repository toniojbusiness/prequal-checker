import type { Cdp } from "../cdp";
import { clickButton, fillSteps, scanPage } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

/** Waits for the form's questions to render once the prefill step is skipped. */
async function formShowing(cdp: Cdp, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await scanPage(cdp)).fields.some((f) => f.name === "firstName")) return;
    await cdp.sleep(300);
  }
}

// Bank of America's own credit card prequalification, linked as "See if you prequalify" from
// bankofamerica.com/credit-cards. Its first page ("See if you prequalify for one of our credit
// cards") offers customers "Log in" and everyone else a prefill from the last 4 of the SSN and
// a mobile number; the run takes "Skip prefill" instead, so no number is looked up or texted.
// The form is then one page: the kind of card wanted (the user's choice, left to them), name,
// date of birth, SSN, phone, email, home address, "Are you a student?", gross annual income
// and "I have read and consent to these terms" (left to the user), ending at
// "See if I prequalify", which the run never clicks.
export default {
  id: "bank-of-america",
  name: "Bank of America",
  startUrl: "https://secure.bankofamerica.com/apply-now-services/cards-prequal/initialize-prequal?requesttype=CCAPQ&appflow=USA&locale=en_US&lobchannelcode=BPCSHL",
  allowedDomains: ["bankofamerica.com", "bac-assets.com"],
  // The first page's "No credit score impact" box: "A soft credit check is all we need."
  softPullPhrases: ["no credit score impact", "a soft credit check is all we need"],
  async fill(ctx) {
    await clickButton(ctx.cdp, /^skip prefill$/i);
    await formShowing(ctx.cdp);
    return fillSteps(ctx, {
      // One page, so there is never a button to advance with.
      next: /(?!)/,
      submit: /^see if i prequalify$/i,
      maxSteps: 2,
    });
  },
} satisfies PrequalAdapter;
