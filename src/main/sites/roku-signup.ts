import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** A password box kept for password managers beside the real one. Never typed into. */
const QUESTIONS: SiteQuestion[] = [{ id: "decoyPassword", ask: [/^fakepassword\b/], controls: ["text"], answer: () => leave() }];

/**
 * Roku, on its own account site, my.roku.com. Its sign-up page is one form: email, first and last
 * name, password, birthday, gender, and required boxes confirming the age of 18 and agreeing to
 * the Terms and Conditions, both ticked. "Continue" creates the account; the payment method Roku
 * asks for next can be skipped and is never entered. The page's reCAPTCHA Enterprise is invisible.
 */
export default {
  kind: "signup",
  id: "roku-signup",
  name: "Roku",
  startUrl: "https://my.roku.com/signup",
  allowedDomains: ["roku.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="firstname"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
