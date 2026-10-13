import { withPasswordRule } from "../adapters/kit/password";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = 'form:has(input[name="firstName"])';

/** 8 to 25 characters with an uppercase and a lowercase letter, a number and one of its own symbols, and nothing else. */
const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[!@#$%^&*()_+\-.=])[A-Za-z\d!@#$%^&*()_+\-.=]{8,25}$/;

/**
 * Wild Fork Foods' free account: its log-in page's "Create an account today" shows first and last
 * name, email and password twice. That form's "Sign Up" makes it (the newsletter's own "Sign Up"
 * lower on the page is never pressed).
 */
export default {
  kind: "signup",
  id: "wildfork-signup",
  name: "Wild Fork Foods",
  startUrl: "https://www.wildforkfoods.com/account/login",
  allowedDomains: ["wildforkfoods.com"],
  category: "retail-food",
  async fill(ctx) {
    await clickButtonIfShown(ctx.cdp, /^create an account today$/i, 15_000);
    await waitForBox(ctx, /first ?name/i);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Wild Fork takes only passwords of 8 to 25 characters with an uppercase and a lowercase letter, a number and one of !@#$%^&*()_+-.=");
    return fillSteps(run, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
