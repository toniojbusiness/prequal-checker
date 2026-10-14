import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Typing Study (free online touch-typing course), on its own site: /register is one form with a
 * username and a password (at most 30 characters each) and two buttons; "register" creates the
 * account, never "log in". No email is asked.
 */
export default {
  kind: "signup",
  id: "typingstudy-signup",
  name: "Typing Study",
  startUrl: "https://www.typingstudy.com/register",
  allowedDomains: ["typingstudy.com"],
  category: "education",
  async fill(ctx) {
    const form = 'form[name="user_form"]';
    await ctx.cdp.waitFor(`${form} input[name="do_register"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, newPassword: `${form} input[name="passwd"]`, maxSteps: 2 });
  },
} satisfies SignupAdapter;
