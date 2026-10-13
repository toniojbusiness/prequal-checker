import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Artfinder (original art and prints), on its own site: "Log in or create an account" asks the email first; "Continue with email" leads a new one to its account step, whose create button makes the account and emails a link to verify it ("Please check your email to verify your account"), opened from Gmail. Its Cookiebot banner is declined. */
export default {
  kind: "signup",
  id: "artfinder-signup",
  name: "Artfinder",
  startUrl: "https://www.artfinder.com/account/login/",
  allowedDomains: ["artfinder.com"],
  emailed: { from: ["artfinder.com"], link: "artfinder.com" },
  category: "retail-home",
  async fill(ctx) {
    await declineCookies(ctx.cdp);
    await ctx.cdp.waitFor('input[type="email"], input[name*="email" i]', 30_000);
    return fillSteps(ctx, { next: /^continue with email$/i, submit: /^(create( an)? account|sign up|register|join( now)?|continue)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
