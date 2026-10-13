import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its password boxes hold 20 characters. */
const PASSWORD_RULE = /^.{1,20}$/;

/**
 * MRC (Model Rectifier Corporation; model train controls), on Volusion: the email twice, the
 * password twice, then the billing name, address and phone; "Submit Registration" makes the
 * consumer account. The page's reCAPTCHA is invisible.
 */
export default {
  kind: "signup",
  id: "modelrectifier-signup",
  name: "MRC (Model Rectifier)",
  startUrl: "https://www.modelrectifier.com/register.php",
  allowedDomains: ["modelrectifier.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form#RegisterForm";
    await ctx.cdp.waitFor(`${form} input#passwordagain`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "MRC takes only passwords of up to 20 characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^submit registration$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
