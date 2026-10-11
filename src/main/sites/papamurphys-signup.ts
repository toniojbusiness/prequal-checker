import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional "Birthday" box takes the month and day only, as MM/DD. */
const QUESTIONS: SiteQuestion[] = [
  { id: "birthMonthDay", ask: [/\bbirthday\b/], controls: ["text"], answer: (p) => text(`${p.dateOfBirth.slice(5, 7)}/${p.dateOfBirth.slice(8, 10)}`) },
];

/**
 * Papa Murphy's own site: first and last name, email, password twice, phone, ZIP, a birthday,
 * email and text offer boxes, unticked, and a required privacy and terms box; "Create Account"
 * makes it.
 */
export default {
  kind: "signup",
  id: "papamurphys-signup",
  name: "Papa Murphy's",
  startUrl: "https://www.papamurphys.com/profile/sign-up/",
  allowedDomains: ["papamurphys.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor("input#zipCode", 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, form: "form:has(input#confirmPassword)", maxSteps: 2 });
  },
} satisfies SignupAdapter;
