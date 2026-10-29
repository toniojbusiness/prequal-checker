import { clickButtonIfShown } from "../adapters/kit/popups";
import { clickLink } from "../adapters/kit/links";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * ScottsMiracle-Gro's free account, on its own sign-in host (auth.scottsmiraclegro.com): its sign-in
 * page's "Create Account" shows first and last name, email and password twice, and that form's
 * "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "scotts-signup",
  name: "Scotts Miracle-Gro",
  startUrl: "https://scottsmiraclegro.com/login",
  allowedDomains: ["scottsmiraclegro.com", "pingone.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail|username/i);
    if (!(await clickButtonIfShown(ctx.cdp, /^create account$/i, 10_000))) await clickLink(ctx.cdp, /^create account$/i);
    await waitForBox(ctx, /first ?name|given/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
