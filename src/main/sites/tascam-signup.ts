import { check, choice, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its country list is named only "country_region_tascam_id"; its privacy box agrees to its privacy notice. */
const QUESTIONS: SiteQuestion[] = [
  { id: "country", ask: [/\bcountry_region_tascam_id\b/], controls: ["select"], answer: () => choice(/^(united states( of america)?|usa|us)$/i) },
  { id: "privacyNotice", ask: [/^i have read the privacy notice\b/], controls: ["checkbox"], answer: () => check() },
];

/**
 * TASCAM ID, TEAC's free customer account (no product needed): "Sign Up for Customer Outside
 * Europe" asks first and last name, email and country, its gender left empty, its subscribe box
 * unticked and its consent box ticked. "Create an Account" makes it and emails a link to set the
 * password, which Gmail opens in the panel, and its "Set Password" page takes the saved one.
 */
export default {
  kind: "signup",
  id: "tascam-signup",
  name: "TASCAM ID",
  startUrl: "https://tascamid.tascam.com/en/auth/signup",
  allowedDomains: ["tascam.com"],
  category: "retail-electronics",
  emailed: { from: ["tascam.com"], link: "tascam.com", setPassword: /^(set|save|submit|confirm)( (the )?password)?$/i },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
