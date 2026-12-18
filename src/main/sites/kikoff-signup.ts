import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Kikoff (credit builder): its sign-up page, "Let's build your credit! Log in or create an account
 * with your email", takes the email alone, with no password. "Continue" emails a 6-digit code
 * ("Verify with your email", six boxes and another "Continue"), read from Gmail, and a new email's
 * code makes the free account and signs it in. The run ends there: the onboarding that follows
 * (contact details with a texted code, identity) and Kikoff's paid plans ("Starting at $5/month")
 * are the user's to take or leave. A known email gets the same code, as a sign-in. Its "Continue
 * with Google" button is never clicked. The code step is mapped from the site's scripts, not seen:
 * reaching it means sending the email.
 */
export default {
  kind: "signup",
  id: "kikoff-signup",
  name: "Kikoff",
  startUrl: "https://kikoff.com/signup",
  allowedDomains: ["kikoff.com"],
  category: "finance",
  emailed: { from: ["kikoff.com"] },
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="email"]', 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 3 });
  },
} satisfies SignupAdapter;
