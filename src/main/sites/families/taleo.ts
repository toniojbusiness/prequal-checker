import { fillSteps } from "../../adapters/stepFiller";
import { withUsernameRule } from "../../adapters/kit/username";
import type { SignupAdapter } from "../../adapters/types";

/**
 * Employers' career sites on Oracle Taleo Enterprise (`<tenant>.taleo.net/careersection/...`), each
 * with its own candidate account. "New User Registration" (`#dialogTemplate-dialogForm`) asks a
 * user name (the profile's username; Taleo takes letters, digits and . _ - @), the password twice
 * and, on most tenants, the email (twice on some); "Register" creates the account and sends the
 * browser on to the tenant's job search, signed in. "Cancel" is never clicked.
 */
export function taleoSignup(id: string, name: string, startUrl: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl,
    allowedDomains: ["taleo.net"],
    category: "services",
    async fill(ctx) {
      const form = "form#dialogTemplate-dialogForm";
      await ctx.cdp.waitFor(`${form} #dialogTemplate-dialogForm-passwordConfirm`, 45_000);
      const fill = withUsernameRule(ctx, /^[A-Za-z0-9._@-]+$/, "Taleo career sites take only user names of letters, digits and . _ - @");
      // One form, so there is never a button to advance with.
      return fillSteps(fill, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
    },
  };
}
