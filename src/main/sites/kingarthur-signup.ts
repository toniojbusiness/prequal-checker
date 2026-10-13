import { clickLink } from "../adapters/kit/links";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * King Arthur Baking, its shop on BigCommerce with its own Auth0 sign-in: the shop's sign-in page's
 * "CREATE ACCOUNT" opens "Sign up" (login.kingarthurbaking.com: email and password); "Continue"
 * creates the account.
 */
export default {
  kind: "signup",
  id: "kingarthur-signup",
  name: "King Arthur Baking",
  startUrl: "https://shop.kingarthurbaking.com/login.php",
  allowedDomains: ["kingarthurbaking.com"],
  category: "retail-food",
  async fill(ctx) {
    await clickLink(ctx.cdp, /^create account$/i);
    await ctx.cdp.waitFor('input[name="password"]', 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
