import { choice, type SiteQuestion } from "../adapters/questions";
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
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
