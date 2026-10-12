import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * RunSignup (race registration), on its own site: "Create your free account" is one form with the
 * first and last name, the email twice, the password twice, address, ZIP, city, country, state and
 * date of birth, and an "I Accept" box where it shows (ticked). "Create Account" creates it; races
 * are paid for separately.
 */
export default {
  kind: "signup",
  id: "runsignup-signup",
  name: "RunSignup",
  startUrl: "https://runsignup.com/CreateAccount",
  allowedDomains: ["runsignup.com"],
  category: "fitness",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      // A bar pinned to the bottom of the window (its small print) covers the create button.
      beforePage: async ({ cdp }) => {
        await cdp.evaluate(`document.querySelectorAll("p.fs-xs-2.margin-0").forEach(p => {
          for (let el = p; el && el !== document.body; el = el.parentElement) {
            if (["fixed", "sticky"].includes(getComputedStyle(el).position)) { el.style.display = "none"; break; }
          }
        })`);
      },
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
