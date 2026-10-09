import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * JetBlue's TrueBlue "Sign Up" page (jetblue.com/trueblue/signup) is one form: first and last
 * name, the email, the date of birth in three boxes (month, day, year), the country (a list
 * opened by a button), the phone number and an optional postal code. "All fields are required"
 * but the postal code. There is no password: the email is the sign-in ("Let's create your
 * credentials, using an email address"). "Sign Up" creates the account and agrees to the
 * TrueBlue terms; there is no terms or offers box, and nothing is sent before it. What follows
 * "Sign Up" hasn't been seen. The page draws its form a few seconds after it loads (none of it
 * showed on one of 4 loads at first), so the run waits for it. The cookie banner ("Manage",
 * "Accept") doesn't cover the form and is left. Chrome's automation got F5's "Client Challenge"
 * page and stayed on it; it showed on none of 4 loads in the app.
 */
export default {
  kind: "signup",
  id: "jetblue-signup",
  name: "JetBlue TrueBlue",
  startUrl: "https://www.jetblue.com/trueblue/signup",
  allowedDomains: ["jetblue.com"],
  async fill(ctx) {
    await waitForBox(ctx, /\bfirst|fname/i, 30_000, "the sign-up form");
    // One page: "Sign Up" creates the account.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^sign up$/i,
      signUp: true,
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
