import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Yesglasses (eyeglasses), on its own site: one register form; "Join" creates the account. */
export default {
  kind: "signup",
  id: "yesglasses-signup",
  name: "Yesglasses",
  startUrl: "https://www.yesglasses.com/register",
  allowedDomains: ["yesglasses.com"],
  category: "vision",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^join$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
