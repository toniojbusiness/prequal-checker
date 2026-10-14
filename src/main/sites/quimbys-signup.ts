import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "Name:" box is the account's username (the box is named so, and signs in), not a full name. */
const QUESTIONS: SiteQuestion[] = [{ id: "username", ask: [/^name:?$/], controls: ["text"], answer: (p) => (p.username ? text(p.username) : null) }];

/**
 * Quimby's Bookstore (independent zine and book store, Chicago), on its own site. Its sign-up page
 * is one form: a name that is the username (the profile's), a password and the email; "Submit"
 * makes the free web account, and the page asks you to check your email for a link to activate
 * it. A name another account holds is answered "already exists".
 */
export default {
  kind: "signup",
  id: "quimbys-signup",
  name: "Quimby's Bookstore",
  startUrl: "https://www.quimbys.com/signup",
  allowedDomains: ["quimbys.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = 'form#loginForm[action="/signup"]';
    await ctx.cdp.waitFor(`${form} input#pwd`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^submit$/i,
      signUp: true,
      form,
      questions: QUESTIONS,
      madeText: /\bcheck your (e-?mail|inbox)\b/i,
      existingAccount: /\balready exists\b/i,
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
