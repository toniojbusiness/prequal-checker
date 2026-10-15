import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "email_2" box, a trap for bots beside the real email box: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "honeypot", ask: [/\bemail_2\b/], controls: ["text"], answer: () => leave() }];

/**
 * Market Street Railway (San Francisco's historic streetcar nonprofit and its museum shop), on
 * WooCommerce: its account page's Register form asks a username (the profile's), the email and a
 * password; "Register" creates the account. The Log in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "streetcar-signup",
  name: "Market Street Railway",
  startUrl: "https://www.streetcar.org/my-account/",
  allowedDomains: ["streetcar.org"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form.register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
