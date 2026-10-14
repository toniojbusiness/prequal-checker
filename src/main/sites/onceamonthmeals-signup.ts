import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The password boxes take 9 or more characters (their minlength). */
const PASSWORD_RULE = /^.{9,}$/;

/**
 * Once A Month Meals (freezer-meal plans and recipes), on its own Rails site: /users/sign_up asks
 * the full name, the email, the ZIP and the password twice, with the required "I agree to the
 * User Agreement" box, ticked; "Next" creates the account. A plan and payment page follows, where
 * the run stops: it never picks a plan nor enters a card.
 */
export default {
  kind: "signup",
  id: "onceamonthmeals-signup",
  name: "Once A Month Meals",
  startUrl: "https://secure.onceamonthmeals.com/users/sign_up",
  allowedDomains: ["onceamonthmeals.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form#new_user";
    await ctx.cdp.waitFor(`${form} #user_password_confirmation`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Once A Month Meals takes only passwords of 9 or more characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^next$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
