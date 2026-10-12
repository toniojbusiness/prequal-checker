import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * P&G brandSAVER (formerly P&G Good Everyday; coupons and rewards), on its own sign-in
 * (account.pgbrandsaver.com): the first name, state, email, a password and a "Ready to start
 * saving?" box (left as the site has it unless required). "Create Account" creates the free
 * account.
 */
export default {
  kind: "signup",
  id: "pgbrandsaver-signup",
  name: "P&G brandSAVER",
  startUrl: "https://pgbrandsaver.com/signup/",
  allowedDomains: ["pgbrandsaver.com"],
  category: "retail-general",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
