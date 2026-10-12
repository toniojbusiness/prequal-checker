import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its country and phone country boxes are search lists that start on the United States and show
 * its code once typed into, so they are left as the site has them.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "country", ask: [/^country \*/, /^country$/], controls: ["text", "select"], answer: () => leave() },
  { id: "phoneCountryCode", ask: [/mobilecountrycode/, /^country code\b/], controls: ["text", "select"], answer: () => leave() },
];

/**
 * Avis Preferred's own enrollment (Avis Budget Group; Budget Fastbreak and Payless are separate
 * programs): names, email (the username), mobile, text and email-offer boxes (the offers box
 * unticked), a password and the address, drawn by script; "Submit" makes the free membership, and
 * its "Account Activation" page asks for the link it emails, which the run opens. The header's
 * "Sign in or Join" is never clicked.
 */
export default {
  kind: "signup",
  id: "avis-signup",
  name: "Avis Preferred",
  startUrl: "https://www.avis.com/en/avis-preferred/enrollment",
  allowedDomains: ["avis.com"],
  emailed: { from: ["avis.com"], link: "avis.com" },
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
