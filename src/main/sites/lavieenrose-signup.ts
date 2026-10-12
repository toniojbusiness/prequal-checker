import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * La Vie en Rose's own US site: first and last name, email, password, an offers box, unticked, and
 * a required terms box; "Create account" makes it. A region dialog ("Canada / United States") and its button sit outside the form, so the whole page is read.
 */
export default {
  kind: "signup",
  id: "lavieenrose-signup",
  name: "La Vie en Rose",
  startUrl: "https://www.lavieenrose.com/us/my-account/account-creation",
  allowedDomains: ["lavieenrose.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#UserModel_Password', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
