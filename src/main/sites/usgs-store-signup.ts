import { withPasswordRule } from "../adapters/kit/password";
import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its one name box asks for the first and last name together. */
const QUESTIONS: SiteQuestion[] = [
  { id: "fullName", ask: [/^enter first and last name only\b/], controls: ["text"], answer: (p) => text(`${p.firstName} ${p.lastName}`) },
];

/**
 * USGS Store (the U.S. Geological Survey's map and pass store), on Drupal Commerce. Its "Create new
 * account" form (beside "Sign into My Account") asks the email twice, the password twice (at least
 * 12 characters with a number, not starting with "!" or "?", without "{"), a contact
 * phone (typed only; no code is sent), the first and last name in one box, and the street address,
 * city, state and ZIP code; "Create new account" makes the free account. Nothing is bought.
 */
export default {
  kind: "signup",
  id: "usgs-store-signup",
  name: "USGS Store",
  startUrl: "https://store.usgs.gov/user/register",
  allowedDomains: ["store.usgs.gov"],
  category: "retail-print",
  async fill(ctx) {
    const form = "form.user-register-form";
    await ctx.cdp.waitFor(`${form} input[name="conf_mail"]`, 30_000);
    const run = withPasswordRule(
      ctx,
      /^(?![!?])(?=.*\d)(?!.*\{).{12,}$/,
      "USGS Store takes only passwords of 12 or more characters with a number, not starting with ! or ? and without {",
    );
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create new account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
