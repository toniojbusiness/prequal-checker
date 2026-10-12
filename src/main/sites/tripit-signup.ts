import { withPasswordRule } from "../adapters/kit/password";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * TripIt (trip planner), on its own site: a free account from one form with the email, a password
 * of 15 or more characters, the home city and an agreement box (ticked). "Create an Account"
 * creates it; it then asks for a code it emails, which Gmail types.
 */
export default {
  kind: "signup",
  id: "tripit-signup",
  name: "TripIt",
  startUrl: "https://www.tripit.com/account/create",
  allowedDomains: ["tripit.com"],
  category: "travel",
  emailed: { from: ["tripit.com"] },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    // Its cookie banner covers the agreement box.
    await clickButtonIfShown(ctx.cdp, /^reject all$/i, 10_000);
    const run = withPasswordRule(ctx, (password) => password.length >= 15, "TripIt takes only passwords of 15 or more characters");
    return fillSteps(run, { next: /(?!)/, submit: /^create an account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
