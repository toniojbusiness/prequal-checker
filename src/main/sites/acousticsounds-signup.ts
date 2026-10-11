import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The site's password rule, from what it says when it turns one down: none of
 * ! " # $ % & ' ( ) * + , . / : ; < = > ? @ [ \ ] _ `, so letters and digits.
 */
const PASSWORD_RULE = /^[A-Za-z0-9]+$/;

/**
 * Acoustic Sounds, on its own storefront. Its log-in page holds the "Returning Customers" form and,
 * beside it, the new-customer form: email twice and the password twice. "Sign Up" creates the
 * account.
 */
export default {
  kind: "signup",
  id: "acousticsounds-signup",
  name: "Acoustic Sounds",
  startUrl: "https://store.acousticsounds.com/index.cfm?get=login",
  allowedDomains: ["acousticsounds.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="email2"])';
    await ctx.cdp.waitFor(form, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Acoustic Sounds takes only passwords of letters and digits");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
