import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Gabe's (off-price department stores), on its members site: one page holds the sign-in form and,
 * beside it, "Become A Member" (email and the password twice), neither in a form of its own, so the
 * run keeps to the part that holds the member email (its boxes go by id). "Join for Free" creates the rewards account.
 */
export default {
  kind: "signup",
  id: "gabes-signup",
  name: "Gabe's",
  startUrl: "https://members.gabesstores.com/auth",
  allowedDomains: ["gabesstores.com", "younity360-gabes.herokuapp.com"],
  category: "retail-general",
  async fill(ctx) {
    const form = ':is(div, section, form):has(#input-email-registration):not(:has(#input-email-login))';
    await ctx.cdp.waitFor(form, 30_000);
    return fillSteps(ctx, { next: /^(next|continue|save|submit)$/i, submit: /^join for free$/i, signUp: true, form, maxSteps: 4 });
  },
} satisfies SignupAdapter;
