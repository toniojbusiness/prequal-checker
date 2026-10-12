import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * nugs.net (live concert streaming), on its own sign-in (id.nugs.net): a free account from the
 * first name, email, a password, a news box (unticked) and a terms box (ticked). "Sign Up" creates
 * it; subscriptions are optional, never started. An email it has an account for is answered "User
 * with email ... already exists."
 */
export default {
  kind: "signup",
  id: "nugs-signup",
  name: "nugs.net",
  startUrl: "https://id.nugs.net/account/register",
  allowedDomains: ["nugs.net"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    // Its Usercentrics consent dialog covers the form until it is answered.
    await clickButtonIfShown(ctx.cdp, /^(deny|deny all|reject all|decline)$/i, 10_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, existingAccount: /\buser with email .{1,120} already exists\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
