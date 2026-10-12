import { stateName, text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its street box keeps only what its address lookup takes, so the street is typed as plain text;
 * its state box takes the state's name, and its "Country Code" box the code (US is its own
 * placeholder).
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "addressLine1", ask: [/^address line 1\b/], controls: ["text"], answer: (p) => text(p.addressLine1.split(",")[0]!.trim()) },
  { id: "state", ask: [/statefull/], controls: ["text"], answer: (p) => text(stateName(p.state)) },
  { id: "countryCode", ask: [/^country code\b/, /countrycode-account-create/], controls: ["text"], answer: () => text("US") },
];

/**
 * Buck Knives' BigCommerce store (headless): name, address, email, phone and password twice;
 * "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "buckknives-signup",
  name: "Buck Knives",
  startUrl: "https://www.buckknives.com/account/create/",
  allowedDomains: ["buckknives.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form[name="account-create"] input#password-confirmation-account-create', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, form: 'form[name="account-create"]', maxSteps: 2 });
  },
} satisfies SignupAdapter;
