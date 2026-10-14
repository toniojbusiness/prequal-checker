import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Milkweed Editions (a nonprofit literary publisher and bookstore, Minneapolis), on Drupal:
 * /user/register asks first and last name, the email and the password twice; "Create new
 * account" creates the account. Drupal's Antibot module sets the form's address once the page's
 * own script runs; there is nothing to solve. The account signs the browser in at once
 * (`?check_logged_in`), with no link to open.
 */
export default {
  kind: "signup",
  id: "milkweed-signup",
  name: "Milkweed Editions",
  startUrl: "https://milkweed.org/user/register",
  allowedDomains: ["milkweed.org"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form#user-register-form";
    await ctx.cdp.waitFor(`${form} #edit-pass-pass2`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create new account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
