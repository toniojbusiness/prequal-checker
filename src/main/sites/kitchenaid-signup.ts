import { check, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * KitchenAid runs two separate accounts: its header's "Sign In or CREATE ACCOUNT" offers one
 * "For Countertop Appliances" (the KitchenAid store, /countertop-appliances/) and one "For Major
 * Appliances" (registration.html: an email box, a terms box and "Sign Up", with a reCAPTCHA).
 * This is the countertop store's, a full form on one page: first and last name, email
 * and "Repeat Email", password and "Repeat password", an optional "Professional discount"
 * (Medical, Teacher, Student, Military, Seniors (50+) and others; left as it is, since a
 * discount needs proof the profile doesn't hold), and the terms box, then "CREATE AN ACCOUNT".
 * The terms box is drawn twice, as a styled button and as the checkbox it stands for, both
 * named termsAndContd and neither labelled: only the checkbox is ticked, so the two can't undo
 * each other. The footer's "SUBSCRIBE NOW" email box is outside the form. The cookie notice
 * offers only "OK" and is left as it is.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "termsAgreement", ask: [/^termsandcontd( \||$)/], controls: ["checkbox"], answer: (_p, f) => (f.inputType === "checkbox" ? check() : leave()) },
  { id: "professionalDiscount", ask: [/\bprofessional discount\b/], controls: ["select"], answer: () => leave() },
];

export default {
  kind: "signup",
  id: "kitchenaid-signup",
  name: "KitchenAid",
  startUrl: "https://www.kitchenaid.com/countertop-appliances/registration",
  allowedDomains: ["kitchenaid.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="usernameConfirm"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
