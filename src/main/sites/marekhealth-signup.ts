import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Marek Health (lab-based health optimization; the account is free, services are paid), on its
 * own site: one sign-up form asks the state lived in, date of birth twice, first and last name, an
 * optional preferred name (left empty), a mobile number with its country, the email twice and the
 * password twice, with two required boxes (its terms and its telehealth informed consent), ticked.
 * "Accept & create account" creates the account. No lab panel is ever bought.
 */
const QUESTIONS: SiteQuestion[] = [
  // Its state list sits inside a label holding only the options' abbreviations ("None non-us AL AK ...").
  { id: "state", ask: [/livingstate/], controls: ["select"], answer: (p) => choice(new RegExp(`^${p.state}$`, "i")) },
  { id: "phoneCountry", ask: [/phone number country/], controls: ["select"], answer: () => choice(/^united states\b/i, /^us\b/i) },
];

export default {
  kind: "signup",
  id: "marekhealth-signup",
  name: "Marek Health",
  startUrl: "https://marekhealth.com/sign-up",
  allowedDomains: ["marekhealth.com"],
  category: "health",
  async fill(ctx) {
    const form = 'form:has(input[name="confirmPassword"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^accept & create account$/i, signUp: true, form, maxSteps: 2, questions: QUESTIONS });
  },
} satisfies SignupAdapter;
