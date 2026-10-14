import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its rule: 8 or more characters with an upper- and a lower-case letter, a digit and one of !@#$%*. */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%*]).{8,}$/;

/**
 * Tour Spec Golf (golf equipment), on Magento with no reCAPTCHA: its create form asks first and
 * last name, the email, a password, an address, a phone and a company (left empty), with the
 * newsletter, suggestions and third-party boxes left unticked; "Create an Account" creates the
 * account.
 */
export default {
  kind: "signup",
  id: "tourspecgolf-signup",
  name: "Tour Spec Golf",
  startUrl: "https://www.tourspecgolf.com/customer/account/create/",
  allowedDomains: ["tourspecgolf.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = "form#form-validate";
    await ctx.cdp.waitFor(`${form} #password`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Tour Spec Golf takes only passwords of 8 or more characters with an upper- and a lower-case letter, a digit and one of !@#$%*");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
