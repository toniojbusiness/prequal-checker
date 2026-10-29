import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Menards' register page shows its sign-in and create-account forms side by side. The create
 * form (#createAccountForm) asks for the account type, first and last name, email and a
 * password (at most 32 characters), and greys out "CREATE ACCOUNT" until they are valid. The
 * account type comes chosen as "Personal" and is left as it is ("Business" is never picked).
 * The scan is kept to the create form, away from the sign-in form and the header's own
 * "CREATE ACCOUNT" link.
 */
export default {
  kind: "signup",
  id: "menards-signup",
  name: "Menards",
  startUrl: "https://www.menards.com/main/register.html",
  allowedDomains: ["menards.com", "menardc.com"],
  async fill(ctx) {
    const form = "#createAccountForm";
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
