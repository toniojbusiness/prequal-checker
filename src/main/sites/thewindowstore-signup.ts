import { withPasswordRule } from "../adapters/kit/password";
import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "Zip/Postal Code" label is tied to no box, and the box's placeholder is only an example ZIP. */
const QUESTIONS: SiteQuestion[] = [{ id: "zip", ask: [/\btxtzip\b/], controls: ["text"], answer: (p) => text(p.zip) }];

/**
 * The Window Store (blinds, shades and window coverings, Wrightwood, California), on its own
 * ASP.NET site. Its sign-up page is "Create an Account": email, first and last name, ZIP code, a
 * phone, the password (at least 6 characters; asked once since October 2026), a trade-professional
 * box (left unticked) and a terms box (ticked); "Create Account" makes the account.
 */
export default {
  kind: "signup",
  id: "thewindowstore-signup",
  name: "The Window Store",
  startUrl: "https://app.thewindowstore.com/LoginSignup.aspx?ReturnUrl=/default.aspx",
  allowedDomains: ["thewindowstore.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = "form#ctl01";
    await ctx.cdp.waitFor(`${form} input#txtPassword`, 30_000);
    const run = withPasswordRule(ctx, /^.{6,}$/, "The Window Store takes only passwords of 6 or more characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
