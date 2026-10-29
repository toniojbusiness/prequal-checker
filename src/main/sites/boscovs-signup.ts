import { clickButtonIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Boscov's (department store), on its new site (October 2026): /signup is one form with first and
 * last name, email and the password twice, and an emails box; "CREATE ACCOUNT" makes the account.
 * A discount wheel ("SPIN NOW") can open over it, which is turned down.
 */
export default {
  kind: "signup",
  id: "boscovs-signup",
  name: "Boscov's",
  startUrl: "https://www.boscovs.com/signup",
  allowedDomains: ["boscovs.com"],
  category: "retail-general",
  async fill(ctx) {
    const form = 'form:has(input[name="confirmPassword"])';
    await ctx.cdp.waitFor(`${form} input[name="confirmPassword"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form,
      maxSteps: 2,
      beforePage: async ({ cdp }) => {
        await clickButtonIfShown(cdp, /^no thanks, i'll skip\b/i, 500);
      },
    });
  },
} satisfies SignupAdapter;
