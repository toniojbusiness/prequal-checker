import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its hidden "captcha" box is a trap for bots, never filled; its optional company is left empty. */
const QUESTIONS: SiteQuestion[] = [
  { id: "captchaTrap", ask: [/\bcaptcha\b/], controls: ["text"], answer: () => leave() },
  { id: "company", ask: [/^company name\b/, /\bcname\b/], controls: ["text"], answer: () => leave() },
];

/**
 * Country Kitchen SweetArt (cake and candy making supplies), on its own ASP.NET store: name,
 * address, country and state, ZIP, the email twice, phone and the password twice; "Create
 * Account" makes the account.
 */
export default {
  kind: "signup",
  id: "countrykitchensa-signup",
  name: "Country Kitchen SweetArt",
  startUrl: "https://www.countrykitchensa.com/account/create/",
  allowedDomains: ["countrykitchensa.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form#aspnetForm";
    await ctx.cdp.waitFor(`${form} input#confirmPassword`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
