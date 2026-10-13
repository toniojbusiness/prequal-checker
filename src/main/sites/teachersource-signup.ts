import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "Please do not send me additional info" box, which opts out of its mailings, is ticked before the form is filled. */
const OPT_OUT = 'form#register_form input[name="opt_out"]';

/** The opt-out box lies under the form's styling, so it is ticked by its own element and then left. */
const QUESTIONS: SiteQuestion[] = [{ id: "mailingOptOut", ask: [/\bdo not send me\b/, /\bopt_out\b/], controls: ["checkbox"], answer: () => leave() }];

/**
 * Educational Innovations (TeacherSource; science kits for teachers), on its own site: first and
 * last name, an optional birth date, title, company, billing address and phone, the email and the
 * password twice, and the mailing opt-out; "Register" makes the account. The page's reCAPTCHA is
 * invisible.
 */
export default {
  kind: "signup",
  id: "teachersource-signup",
  name: "Educational Innovations",
  startUrl: "https://www.teachersource.com/member_register",
  allowedDomains: ["teachersource.com"],
  category: "education",
  async fill(ctx) {
    const form = "form#register_form";
    await ctx.cdp.waitFor(`${form} input#password_confirm`, 30_000);
    await ctx.cdp.evaluate(`(() => { const box = document.querySelector(${JSON.stringify(OPT_OUT)}); if (box && !box.checked) box.click(); })()`);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
