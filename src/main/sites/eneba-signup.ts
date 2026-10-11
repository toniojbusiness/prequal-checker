import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The form's password rule, in its own words: at least 8 characters with at least one number or special symbol. */
const PASSWORD_RULE = /^(?=.*[^A-Za-z]).{8,}$/;

/**
 * Eneba, a games marketplace on its own account host, my.eneba.com. Its registration page is one
 * form: email, the password twice and a personalized-offers box (unticked if the site ticks it).
 * "Create account" creates the account and confirms the age and terms by the click itself ("By
 * creating account I confirm I am at least ...").
 */
export default {
  kind: "signup",
  id: "eneba-signup",
  name: "Eneba",
  startUrl: "https://my.eneba.com/us/registration",
  allowedDomains: ["eneba.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="passwordRepeat"])';
    await ctx.cdp.waitFor(form, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Eneba takes only passwords of at least 8 characters with a number or special symbol");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
