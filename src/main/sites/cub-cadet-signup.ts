import { leave, uncheck, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = 'form:has(input[name="confirmPassword"])';

/**
 * Its phone's country list ("Country selector", the United States already chosen) is left as it
 * is. Its boxes for hearing from Cub Cadet "By Email" and "By SMS", and "Yes, you can share my
 * data for digital ad improvement", all optional: unticked.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "phoneCountry", ask: [/^country selector$/], controls: ["select"], answer: () => leave() },
  { id: "contactByEmail", ask: [/^by e-?mail$/], controls: ["checkbox"], answer: () => uncheck() },
  { id: "contactBySms", ask: [/^by sms$/], controls: ["checkbox"], answer: () => uncheck() },
  { id: "shareData", ask: [/\bshare my data\b/], controls: ["checkbox"], answer: () => uncheck() },
];

/**
 * Cub Cadet (MTD, its own accounts), on its own store since December 2026 (it was on Salesforce
 * Commerce Cloud). Its old register address opens the new store with its "Create account" panel
 * over the page (#register): first and last name, email, an optional phone and the password
 * twice, with the three optional boxes; "Complete registration" makes the account. The newsletter
 * form under the page is never filled.
 */
export default {
  kind: "signup",
  id: "cub-cadet-signup",
  name: "Cub Cadet",
  startUrl: "https://www.cubcadet.com/en-us/products/parts#register",
  allowedDomains: ["cubcadet.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor(`${FORM} input[name="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^complete registration$/i, signUp: true, questions: QUESTIONS, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
