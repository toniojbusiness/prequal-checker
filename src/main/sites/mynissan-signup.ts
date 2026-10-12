import { choice, type SiteQuestion } from "../adapters/questions";
import { withPasswordRule } from "../adapters/kit/password";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its required mobile carrier list (no label, named mobCarrier): the captain's answer (2026-10-12) is Verizon. */
const QUESTIONS: SiteQuestion[] = [{ id: "mobileCarrier", ask: [/\bmobcarrier\b/i, /\bcarrier\b/i], controls: ["select"], answer: () => choice(/^verizon/i) }];

/**
 * MyNISSAN (Nissan owner accounts), on its own site: one form with an optional VIN (left empty),
 * email, password, name, address, ZIP, city, state, mobile number and its carrier, and a terms box
 * (ticked). "Register" creates the account; no VIN is needed.
 */
export default {
  kind: "signup",
  id: "mynissan-signup",
  name: "MyNISSAN",
  startUrl: "https://www.nissanusa.com/owners/registration",
  allowedDomains: ["nissanusa.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    // It answered the main password "does not meet the password policy requirements" without saying
    // the policy; its sign-in (Gigya) takes 8 to 32 letters and digits with upper and lower case and a digit.
    const run = withPasswordRule(ctx, /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[A-Za-z\d]{8,32}$/, "MyNISSAN takes only passwords of 8 to 32 letters and digits, with upper and lower case and a digit");
    return fillSteps(run, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
