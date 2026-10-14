import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Ultimate Member's strong-password rule: 8 to 30 characters with a lower-case and an upper-case letter and a digit. */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,30}$/;

/**
 * Americano (a New Jersey Hispanic bilingual newspaper), its free account on WordPress with
 * Ultimate Member: /join-user/'s "Register" form asks a username, first and last name, the email
 * and the password twice; "Register" creates the account. The footer's newsletter form is never
 * filled.
 */
export default {
  kind: "signup",
  id: "americanonewspaper-signup",
  name: "Americano",
  startUrl: "https://www.americanonewspaper.com/join-user/",
  allowedDomains: ["americanonewspaper.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form:has(#um-submit-btn)";
    await ctx.cdp.waitFor(`${form} input[data-key="confirm_user_password"]`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Americano takes only passwords of 8 to 30 characters with a lower-case and an upper-case letter and a digit");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
