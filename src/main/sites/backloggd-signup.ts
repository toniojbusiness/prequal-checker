import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Backloggd (game diary community), on its own site: a free account from a username, a password,
 * the email, the first name, a terms box and an age-13 box (both ticked). "Register" creates it.
 */
export default {
  kind: "signup",
  id: "backloggd-signup",
  name: "Backloggd",
  startUrl: "https://backloggd.com/register/",
  allowedDomains: ["backloggd.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
