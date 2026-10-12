import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * P&G brandSAVER (formerly P&G Good Everyday), its own Auth0 sign-up at account.pgbrandsaver.com:
 * first name, state, email and password; "CREATE ACCOUNT" creates the free coupons account. Its
 * "Ready to start saving?" consent box is left as it is unless the site requires it.
 */
export default {
  kind: "signup",
  id: "pg-brandsaver-signup",
  name: "P&G brandSAVER",
  startUrl: "https://pgbrandsaver.com/signup/",
  allowedDomains: ["pgbrandsaver.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="ulp-first-name"]', 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
