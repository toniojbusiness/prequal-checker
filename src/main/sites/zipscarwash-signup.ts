import { choice, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * ZIPS Car Wash (the car wash chain; the account is free, memberships are paid), on its own
 * Livewire site: one page of four steps. The first asks the email and the password twice;
 * "Register" creates the account, and the code it emails goes in "Verify Email", read from Gmail.
 * Then first and last name, the nearest wash (none is in Nevada, so the first listed), ZIP and
 * date of birth ("Add Info"), and an optional phone, left empty with its text consent unticked
 * ("Complete"). No vehicle is asked.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "nearestLocation", ask: [/nearest.?location/], controls: ["select"], answer: () => choice(/\S/) },
  { id: "textPhone", ask: [/^phone\b/], controls: ["text"], answer: () => leave() },
];

export default {
  kind: "signup",
  id: "zipscarwash-signup",
  name: "ZIPS Car Wash",
  startUrl: "https://zipscarwash.com/register",
  allowedDomains: ["zipscarwash.com"],
  emailed: { from: ["zipscarwash.com"], confirm: /^verify email$/i },
  category: "services",
  async fill(ctx) {
    await ctx.cdp.waitFor('form[wire\\:submit="register"] input[type="password"]', 30_000);
    return fillSteps(ctx, {
      next: /^(verify email|add info|complete)$/i,
      submit: /^register$/i,
      signUp: true,
      maxSteps: 6,
      questions: QUESTIONS,
      // The second step's code box, shown on the same page once "Register" is answered.
      blockers: [{ selector: 'input[name="confirmation_code"]', what: "the code it emailed you", emailed: true }],
    });
  },
} satisfies SignupAdapter;
