import { choice, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its OK-to-email Yes or No is answered No, its residence type Residential; its optional company and
 * suite boxes are left empty, and its "same as shipping" boxes as the site has them.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "marketingChoice", ask: [/\boktoemail\b/, /\bok to email\b/], controls: ["radio"], answer: () => choice(/\bno\b/i) },
  { id: "residenceType", ask: [/\bresidencetype\b/, /\bresidence type\b/], controls: ["select"], answer: () => choice(/^residential$/i) },
  { id: "company", ask: [/\bcompany\b/], controls: ["text"], answer: () => leave() },
  { id: "suite", ask: [/\bsuite\b/], controls: ["text"], answer: () => leave() },
  { id: "sameAsShipping", ask: [/\bequalsshipping\b/, /\bsame as shipping\b/], controls: ["checkbox"], answer: () => leave() },
];

/**
 * Mad River Outfitters (fly fishing gear), on its own ASP.NET store: name, email, the password twice,
 * phone and OK-to-email, then the shipping name, phone and address (the billing one is the same);
 * "Create Account" makes the account.
 */
export default {
  kind: "signup",
  id: "madriveroutfitters-signup",
  name: "Mad River Outfitters",
  startUrl: "https://www.madriveroutfitters.com/createaccount.aspx",
  allowedDomains: ["madriveroutfitters.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = "form#aspnetForm";
    await ctx.cdp.waitFor(`${form} input[id$="txtPasswordConfirm"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
