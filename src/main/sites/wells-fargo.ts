import type { Cdp } from "../cdp";
import { fillSteps, scanPage } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

/**
 * The page opens on "Are you a Wells Fargo Online customer?" with No chosen, which shows the
 * form to fill by hand; Yes swaps in Wells Fargo's sign-on to prefill it instead. Keeps No,
 * so the run never fills (or types a password into) the sign-on.
 */
async function keepFillingByHand(cdp: Cdp): Promise<void> {
  const fields = (await scanPage(cdp)).fields.filter((f) => f.control === "radio" && /wells fargo online/i.test(f.question));
  const no = fields.find((f) => /^no$/i.test(f.label.trim()));
  if (!no) throw new Error(`Wells Fargo no longer asks whether you are an online customer; stopping before entering any data`);
  if (!no.checked) await cdp.click(`[data-pq-id="${no.clickId}"]`);
}

// Wells Fargo's "Check for prequalified credit card offers", linked as "Check for offers" from
// creditcards.wellsfargo.com. One page: name and middle initial, home address (marked up as a
// lookup, but none comes up), city, State dropdown, ZIP and the last 4 of the SSN, then a
// checkbox authorizing a "soft pull" of the credit report, left for the user. Its submit button
// says only "Continue", so the run never clicks a Continue here: there is no step after it.
export default {
  id: "wells-fargo",
  name: "Wells Fargo",
  startUrl: "https://web.secure.wellsfargo.com/credit-cards/yourinfo/?sub_channel=WEB&vendor_code=WF&lang=en",
  allowedDomains: ["wellsfargo.com"],
  softPullPhrases: ["no impact to your credit score", "my credit score will not be affected"],
  async fill(ctx) {
    await keepFillingByHand(ctx.cdp);
    return fillSteps(ctx, {
      // One page, so there is never a button to advance with.
      next: /(?!)/,
      // The form's own submit, which reads "Continue" and requests the offers.
      submit: /^continue$/i,
      maxSteps: 2,
    });
  },
} satisfies PrequalAdapter;
