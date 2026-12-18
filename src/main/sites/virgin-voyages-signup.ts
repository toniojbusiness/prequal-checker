import { DEEP } from "../cdp";
import { choice, leave, type SiteQuestion } from "../adapters/questions";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Page-side: readies the page for the filler. The footer's newsletter form (its own <form>,
 * outside the sign-up) marks its "Yes, I want to receive emails" box required, which would
 * otherwise be asked of the user as if the account needed it: it stops counting as required.
 * The birthday's Month and Day dropdowns and Year box are labelled only "Month", "Day" and
 * "Year", under a "Date of birth" label five levels up that the filler doesn't reach: they are
 * labelled by the whole question instead.
 */
const PREPARE = `(() => {
  ${DEEP}
  for (const el of deepAll(".js-SubscriptionForm input, .js-SubscriptionForm select")) el.removeAttribute("required");
  for (const el of deepAll('form[name="signUpForm"] [data-field-name="dob"] select, form[name="signUpForm"] [data-field-name="dob"] input:not([type=hidden])')) {
    const part = el.getAttribute("aria-label");
    if (/^(month|day|year)$/i.test(part || "")) el.setAttribute("aria-label", "Date of birth " + part.toLowerCase());
  }
})()`;

/**
 * "Virgin Voyages Email Updates", a required choice between "Yes please! I want to receive email
 * updates from Virgin Voyages" and "No, thank you": a sign-up never opts in to marketing, so "No,
 * thank you" is picked, where it used to go to the user on every run. The page draws the choice
 * as two buttons and keeps a hidden radio input in step with each (ids ending "-input-true" and
 * "-input-false"), which reads as the same question once more, with no words to pick by: those
 * are left to the page.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "marketingChoiceInput", ask: [/\breceiveemailnotification-input-/], controls: ["radio"], answer: () => leave() },
  { id: "marketingChoice", ask: [/\bvirgin voyages email updates\b/], controls: ["radio"], answer: () => choice(/^no,? thank you\b/i) },
];

/**
 * Virgin Voyages' sign-up page offers social sign-ups and "Sign up with email", which opens the
 * form (name, an optional preferred name, email, password, date of birth, a required yes or no
 * on its email updates, answered no (see QUESTIONS), an optional Virgin Red box left as it is).
 * The form's own submit button reads "Sign up with email" too; it creates the account, agreeing
 * to the terms by the click ("By Continuing, you are accepting our Terms of Service").
 */
export default {
  kind: "signup",
  id: "virgin-voyages-signup",
  name: "Virgin Voyages",
  startUrl: "https://www.virginvoyages.com/auth/v1/signup",
  allowedDomains: ["virginvoyages.com"],
  async fill(ctx) {
    await clickButton(ctx.cdp, /^sign up with email$/i);
    await ctx.cdp.waitFor('form[name="signUpForm"] [data-field-name="dob"] select', 15_000);
    await ctx.cdp.evaluate(PREPARE);
    // One form, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up with email$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
