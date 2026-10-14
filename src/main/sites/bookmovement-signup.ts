import { withPasswordRule } from "../adapters/kit/password";
import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The "Name" box (landing_fname) takes the first name. */
const QUESTIONS: SiteQuestion[] = [{ id: "firstName", ask: [/\blanding_fname\b/, /^name$/], controls: ["text"], answer: (p) => text(p.firstName) }];

/**
 * The site's password rule, from its hint ("at least 6 characters and a mix of letters and
 * numbers"): letters and digits, both, 6 or more. The main password came back to the form
 * (`?error=`) on both profiles.
 */
const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d)[A-Za-z0-9]{6,}$/;

/**
 * BookMovement (the book-club community), on its own PHP site: /sign_up asks a name, the email and
 * a password; "Get instant access" creates the free account.
 */
export default {
  kind: "signup",
  id: "bookmovement-signup",
  name: "BookMovement",
  startUrl: "https://www.bookmovement.com/sign_up",
  allowedDomains: ["bookmovement.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form#landing_page";
    await ctx.cdp.waitFor(`${form} #landing_password`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "BookMovement takes only passwords of 6 or more letters and digits, with both");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^get\s+instant\s+access$/i, signUp: true, form, maxSteps: 2, questions: QUESTIONS });
  },
} satisfies SignupAdapter;
