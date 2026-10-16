import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its hidden "Leave this field blank" box, a trap for bots: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "honeypot", ask: [/\bleave this field blank\b/i], controls: ["text"], answer: () => leave() }];

const FORM = "form#user-register-form";

/**
 * American Medical Association's free account (newsletters and saved content, open to anyone), on
 * Drupal: "Create Free Account" asks the first and last name, the email and a username (the
 * profile's); "Create new account" makes it and emails a one-time link to set the password, which
 * Gmail opens in the panel. The footer's newsletter form is never filled.
 */
export default {
  kind: "signup",
  id: "ama-signup",
  name: "American Medical Association",
  startUrl: "https://www.ama-assn.org/user/register",
  allowedDomains: ["ama-assn.org"],
  category: "health",
  emailed: { from: ["ama-assn.org"], link: "ama-assn.org", setPassword: /^(save|set|submit)( (the )?password)?$/i },
  async fill(ctx) {
    await ctx.cdp.waitFor(`${FORM} input[name="mail"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create new account$/i, signUp: true, form: FORM, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
