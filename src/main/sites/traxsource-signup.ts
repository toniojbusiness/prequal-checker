import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The optional "Recovery Phone", left empty: an account needs none. */
const QUESTIONS: SiteQuestion[] = [{ id: "recoveryPhone", ask: [/recovery phone/], controls: ["text"], answer: () => leave() }];

/**
 * Traxsource (electronic and dance music download store, New Jersey), on its own site: /signup is
 * one form: a username, the password twice, the email twice, first and last name and the country,
 * an optional recovery phone (left, see QUESTIONS) and three newsletter boxes, left unticked. Its
 * "Submit" link posts the form by script and shows the site's reply in place of it.
 */
export default {
  kind: "signup",
  id: "traxsource-signup",
  name: "Traxsource",
  startUrl: "https://www.traxsource.com/signup",
  allowedDomains: ["traxsource.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form#signupFrm";
    await ctx.cdp.waitFor(`${form} input#password2`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
