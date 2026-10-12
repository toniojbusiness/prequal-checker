import { clickLink } from "../adapters/kit/links";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * American Kennel Club, on its own site: the header's "Sign In" panel's "Create your AKC account
 * now" opens the email, first and last name and the password twice. "Create Account" creates the
 * free account (dog registration is separate).
 */
export default {
  kind: "signup",
  id: "akc-signup",
  name: "American Kennel Club",
  startUrl: "https://www.akc.org/",
  allowedDomains: ["akc.org"],
  category: "pets",
  async fill(ctx) {
    // The header's "Sign In" panel has "Create your AKC account now", clicked next.
    if (!(await clickButtonIfShown(ctx.cdp, /^sign in$/i, 15_000))) await clickLink(ctx.cdp, /^sign in$/i);
    if (!(await clickButtonIfShown(ctx.cdp, /create your akc account/i, 10_000))) await clickLink(ctx.cdp, /create your akc account/i);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
