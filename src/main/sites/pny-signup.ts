import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The site's password rule: 7 or more characters with a digit and a symbol. */
const PASSWORD_RULE = /^(?=.*\d)(?=.*[^A-Za-z0-9]).{7,}$/;

/**
 * PNY (PC memory, SSDs, flash drives and graphics cards), on its own ASP.NET site:
 * /my-account/register asks first and last name, a phone (no code is texted), the email, a
 * username and the password twice, with a "Remember me" box left unticked; its "Submit" (a link
 * posting the form back, given the button role first) creates the account.
 */
export default {
  kind: "signup",
  id: "pny-signup",
  name: "PNY",
  startUrl: "https://www.pny.com/my-account/register",
  allowedDomains: ["pny.com"],
  category: "retail-electronics",
  async fill(ctx) {
    const form = "form#form1";
    await ctx.cdp.waitFor("#ctl01_wseppRegisterForm_txtConfirmPassword", 30_000);
    await ctx.cdp.evaluate(`(document.querySelector("#ctl01_lbtnRegister")?.setAttribute("role", "button"), true)`);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "PNY takes only passwords of 7 or more characters with a digit and a symbol");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
