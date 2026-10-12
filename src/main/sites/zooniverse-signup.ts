import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Zooniverse (citizen science), on its own site: a free volunteer account from a username, the
 * password twice, the email, an optional real name, the privacy-policy box (ticked), two email
 * boxes and an under-16 box (both left unticked). "Register" creates it.
 */
export default {
  kind: "signup",
  id: "zooniverse-signup",
  name: "Zooniverse",
  startUrl: "https://www.zooniverse.org/accounts/register",
  allowedDomains: ["zooniverse.org"],
  category: "education",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
