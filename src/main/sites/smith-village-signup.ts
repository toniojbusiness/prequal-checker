import { check, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its hidden `hp_` box, a trap for bots, left empty, and its required consent ("I consent to use my
 * personal information for account management, ..."), ticked.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "honeypot", ask: [/^hp_/i], controls: ["text"], answer: () => leave() },
  { id: "termsAgreement", ask: [/\bi consent to use my personal information\b/i], controls: ["checkbox"], answer: () => check() },
];

/**
 * Smith Village Home Furnishings (a furniture store, Jacobus, Pennsylvania; its wishlist account), on the furniture-retailer platform Creative Interiors and
 * Design uses: its register form asks the name, the address, a ZIP, a phone, the email, the
 * password twice and the required consent box (ticked); "Create My Account" creates it.
 */
export default {
  kind: "signup",
  id: "smith-village-signup",
  name: "Smith Village Home Furnishings",
  startUrl: "https://smithvillage.com/register",
  allowedDomains: ["smithvillage.com"],
  category: "retail-home",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="password_confirmation"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
