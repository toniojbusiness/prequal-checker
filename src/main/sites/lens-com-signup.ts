import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Lens.com (contact lenses), on its own site: its sign-in page has a "New Customers. Create an
 * account below" form (email and a password) beside the sign-in form, which is never filled; its
 * own button creates the account. The header's "Sign Up" is a newsletter box, never used.
 */
export default {
  kind: "signup",
  id: "lens-com-signup",
  name: "Lens.com",
  startUrl: "https://www.lens.com/common/secure/login.asp",
  allowedDomains: ["lens.com"],
  category: "vision",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^(create (an )?account|continue|submit|sign up)$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
