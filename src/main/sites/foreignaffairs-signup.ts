import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Foreign Affairs, on its own site: "Create your account. Register for free" with the email, a
 * password, an optional subscriber box (left empty), a newsletter box (unticked) and the terms box
 * (ticked). "Complete Registration" creates it.
 */
export default {
  kind: "signup",
  id: "foreignaffairs-signup",
  name: "Foreign Affairs",
  startUrl: "https://www.foreignaffairs.com/user/register",
  allowedDomains: ["foreignaffairs.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^complete registration$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
