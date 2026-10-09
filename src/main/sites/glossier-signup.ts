import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The birthday box opens a date picker whose typed format is unknown; it's optional, so it stays empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "birthday", ask: [/customer\[birthday\]/], controls: ["text"], answer: () => leave() }];

/**
 * Glossier keeps Shopify's classic customer accounts: /account/register is one form with first
 * and last name, email, password, an optional birthday and ZIP, a required terms box, and
 * optional email and text boxes (left as they are), ending in "Create an account". The footer's
 * newsletter has its own email box and "Submit" button, so the scan is kept to the account form.
 * The page tries to open shop.app's Shop sign-up check; that navigation is blocked and the form
 * works without it. Shopify may ask for an hCaptcha after the create click, which goes to the
 * user.
 */
export default {
  kind: "signup",
  id: "glossier-signup",
  name: "Glossier",
  startUrl: "https://www.glossier.com/account/register",
  allowedDomains: ["glossier.com"],
  fill: (ctx) =>
    // One page, so there is never a button to advance with.
    fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form: "form#create_customer", questions: QUESTIONS, maxSteps: 2 }),
} satisfies SignupAdapter;
