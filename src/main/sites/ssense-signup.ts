import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { enterEmail } from "../adapters/kit/emailFirst";
import { clickIfShown } from "../adapters/kit/popups";

/**
 * The create form's newsletter choice ("Sign up for newsletters and personalized shopping
 * reminders ...": Menswear, Womenswear or Not now), which must be answered: "Not now".
 */
const QUESTIONS: SiteQuestion[] = [
  {
    id: "marketingChoice",
    ask: [/sign up for newsletters/, /^(menswear|womenswear|not now)( \||$)/],
    controls: ["radio"],
    answer: () => choice(/^not now$/i),
  },
];

/**
 * SSENSE signs in and creates accounts from one email-first page ("Login or Create account").
 * Continue looks the email up: a known one gets "Welcome back" and its password, a new one the
 * create form: the email, a password (at least 6 characters) twice and the newsletter choice
 * (see QUESTIONS), ending in "Create an account", which agrees to the terms by the click itself.
 * The create form was read from the site's script, as the email step can't be passed without
 * typing. Creating the account emails a link to activate it, which the user opens. The scan is
 * kept to the page's main column, away from the footer's newsletter form. The cookie notice,
 * which offers only "OK", is closed with its X.
 * Once it is sent, Gmail opens the emailed link in the panel (see SignupAdapter.emailed).
 */
export default {
  kind: "signup",
  id: "ssense-signup",
  name: "SSENSE",
  startUrl: "https://www.ssense.com/en-us/account/login",
  allowedDomains: ["ssense.com"],
  emailed: { from: ["ssense.com"], link: "ssense.com" },
  async fill(ctx) {
    await clickIfShown(ctx.cdp, "#onetrust-close-btn-container button", 8000);
    const email = await enterEmail(ctx, {
      email: 'input[data-test="loginLandingEmailInput"]',
      button: /^continue$/i,
      newEmail: /\bcreate an account\b|\bconfirm password\b/i,
      knownEmail: /\bwelcome back\b|enter your password to log ?in|forgot your password\?/i,
    });
    if (email === "existing-account") {
      ctx.log("SSENSE already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    return fillSteps(ctx, {
      // One page, so there is never a button to advance with.
      next: /(?!)/,
      submit: /^create an account$/i,
      signUp: true,
      form: "main#wrap",
      questions: QUESTIONS,
      existingAccount: /\ba member with (the )?same e-?mail already exists\b/i,
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
