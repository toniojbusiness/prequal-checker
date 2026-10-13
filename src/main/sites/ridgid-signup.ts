import { choice, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its required mailing-list question (a Yes or No pair) is answered No; its optional occupation is left unpicked. */
const QUESTIONS: SiteQuestion[] = [
  { id: "marketingChoice", ask: [/\bsubscribe to the ridgid pipeline\b/, /\bmailinglistoptin\b/, /\bfirst access to the latest products\b/, /\bdon.t want to receive ongoing information\b/], controls: ["radio"], answer: () => choice(/^no\b/i) },
  { id: "occupation", ask: [/^occupation\b/], controls: ["select"], answer: () => leave() },
];

/**
 * RIDGID (Emerson's tools), on its own site: a username (the profile's), the password twice,
 * country, first and last name, an optional phone, email, occupation, year of birth, address, ZIP
 * and a mailing-list Yes or No; "Submit request" makes the account.
 */
export default {
  kind: "signup",
  id: "ridgid-signup",
  name: "RIDGID",
  startUrl: "https://www.ridgid.com/us/en/create-account",
  allowedDomains: ["ridgid.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = 'form:has(input[name="ConfirmPassword"])';
    await ctx.cdp.waitFor(`${form} input[name="ConfirmPassword"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit request$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
