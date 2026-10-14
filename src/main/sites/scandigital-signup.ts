import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * ScanDigital (photo, slide, film and video digitizing by mail), on its own site. Its log-in page
 * holds, beside the "Login" form, the register form: first and last name, email and a password
 * twice; "Register" makes the free account (orders are paid separately).
 */
export default {
  kind: "signup",
  id: "scandigital-signup",
  name: "ScanDigital",
  startUrl: "https://www.scandigital.com/login",
  allowedDomains: ["scandigital.com"],
  category: "services",
  async fill(ctx) {
    const form = "form#registerForm";
    await ctx.cdp.waitFor(`${form} input[name="password_confirmation"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
