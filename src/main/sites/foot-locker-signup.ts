import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The password rule, as the form lists it beside its box: 10 to 100 characters, upper and
 * lowercase letters, a number and a special character, of ! @ # $ % ^ * ( ) _ - + { } ; : . ,
 * only. A password without a special character is turned down only once "Join FLX Rewards" is
 * clicked ("The provided password does not contain at least one special character").
 */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^*()_\-+{};:.,])[A-Za-z\d!@#$%^*()_\-+{};:.,]{10,100}$/;

/**
 * Foot Locker, Kids Foot Locker and Champs Sports share one free FLX Rewards account: creating
 * one is joining FLX. One page (name, email, mobile number, ZIP, password, an optional
 * marketing emails box, which the site ticks and the run unticks) ending in "Join FLX Rewards",
 * whose click agrees to the terms. The password follows PASSWORD_RULE.
 */
export default {
  kind: "signup",
  id: "foot-locker-signup",
  name: "Foot Locker, Kids Foot Locker, Champs Sports",
  startUrl: "https://www.footlocker.com/account/create",
  allowedDomains: ["footlocker.com"],
  fill(ctx) {
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Foot Locker takes only passwords of 10 to 100 characters with upper and lowercase letters, a number and a special character, of !@#$%^*()_-+{};:., only");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^join flx rewards$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
