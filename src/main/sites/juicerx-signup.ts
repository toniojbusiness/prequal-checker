import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its mobile number's country code (+1 already chosen) and its province box (for other countries) are left as they are. */
const QUESTIONS: SiteQuestion[] = [
  { id: "mobileCountryCode", ask: [/\bmobile_number_cc\b/], controls: ["select"], answer: () => leave() },
  { id: "province", ask: [/^province\b/, /\bcontent_province\b/], controls: ["text"], answer: () => leave() },
];

/**
 * JuiceRx (cold-pressed juice and cleanse delivery, Chicago), on PeopleVine: its register page
 * asks the email, the password twice, a mobile number (no code is texted), the name and the
 * address, with email and text opt-in boxes, unticked if the site ticks them; "Register" makes the
 * account.
 */
export default {
  kind: "signup",
  id: "juicerx-signup",
  name: "JuiceRx",
  startUrl: "https://www.drinkjuicerx.com/register",
  allowedDomains: ["drinkjuicerx.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form#mainForm";
    await ctx.cdp.waitFor(`${form} input#content_password_confirm`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
