import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Chewy's accounts are run by Keycloak, under www.chewy.com/auth. Its create-account address
 * (/app/register) opens Keycloak's registration page, "Create account": the full name in one box
 * ("Your Name"), the email, and "Next"; the page says creating the account agrees to Chewy's
 * Privacy Policy and Terms of Use, with no box to tick. What follows "Next" was not seen while
 * mapping, since it means sending the email: the run fills whatever it asks (a password, by
 * Keycloak's usual registration) and stops on "Create Account". A known email gets Keycloak's
 * "Email already exists." Kasada's bot protection guards the site; it let the app's panel
 * through on every load seen, and refuses plain fetches.
 *
 * Seen in a real run: "Next" leads to "Choose a method to create an account", which comes set to
 * "Get a one-time code" (a code texted to a mobile number, its box required, and "Send Code").
 * The run picks "Create a password" instead, which asks for the password and creates the account
 * with it.
 */
export default {
  kind: "signup",
  id: "chewy-signup",
  name: "Chewy",
  startUrl: "https://www.chewy.com/app/register",
  allowedDomains: ["chewy.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="fullName"]', 30_000);
    return fillSteps(ctx, {
      next: /^next$/i,
      submit: /^create (an )?account$/i,
      signUp: true,
      existingAccount: /\bemail already exists\b/i,
      // Never the texted code: the password method, once, before the page is filled.
      beforePage: async ({ cdp }, scan) => {
        const method = scan.fields.find((f) => f.control === "radio" && /^create a password\b/i.test(f.label));
        if (method && !method.checked) await cdp.click(`[data-pq-id="${method.clickId}"]`);
      },
      maxSteps: 4,
    });
  },
} satisfies SignupAdapter;
