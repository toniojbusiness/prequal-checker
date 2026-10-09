import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = 'form:has(input[name="ConfirmPassword"])';

/**
 * Acer's "Region/Country" list is named CountryCode, which reads as a phone's country code.
 * It is where the user lives: the profile's address is in the United States.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "country", ask: [/^region\/country\b/], controls: ["select"], answer: () => choice(/^united states$/i) },
];

/**
 * Acer's account (Acer ID) sign-up page is one form: email, a password and the password again,
 * first and last name, "Region/Country" and "Language" lists, an "I have read and agree to the
 * terms of Acer's Privacy Policy" box, which is ticked, and an "I agree to receive news and
 * offers from Acer" box, left as it is. Above "Sign Up" (greyed out until the form is complete)
 * sits a reCAPTCHA checkbox, seen on every load, which the run leaves for the user to tick once
 * the form is filled. The "Continue with" social sign-ins sit outside the form, so the scan is
 * kept to it. What follows "Sign Up" is unseen here.
 */
export default {
  kind: "signup",
  id: "acer-signup",
  name: "Acer",
  startUrl: "https://www.acer.com/us-en/account/sign-up",
  allowedDomains: ["acer.com"],
  captchaAtSubmit: true,
  async fill(ctx) {
    await ctx.cdp.waitFor(`${FORM} input[name="FirstName"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: FORM, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
