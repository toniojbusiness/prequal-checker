import { leave, text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "Desired login" box is the username; the optional name and theme are left as they are. */
const QUESTIONS: SiteQuestion[] = [
  { id: "username", ask: [/^desired login\b/], controls: ["text"], answer: (p) => (p.username ? text(p.username) : null) },
  { id: "optionalExtras", ask: [/^name \(optional\)/, /^preferred theme\b/], controls: ["text", "select"], answer: () => leave() },
];

/**
 * Mushroom Observer (fungus observations, run by the nonprofit Mushroom Observer, Inc.), on Rails.
 * Its sign-up page is one form: a login (the profile's username), the password twice, the email
 * twice, and an optional name and theme (left as they are); "Signup" makes the free account and
 * emails a verification link.
 */
export default {
  kind: "signup",
  id: "mushroomobserver-signup",
  name: "Mushroom Observer",
  startUrl: "https://mushroomobserver.org/account/signup",
  allowedDomains: ["mushroomobserver.org"],
  category: "education",
  async fill(ctx) {
    const form = "form#account_signup_form";
    await ctx.cdp.waitFor(`${form} input#new_user_email_confirmation`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^signup$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
