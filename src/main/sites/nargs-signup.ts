import { leave, uncheck, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its "Website" box at the top of the form is a honeypot, left empty; the printed quarterly box,
 * ticked by the site, is a mailing (the society posts its magazine), unticked with the two
 * notice boxes beside it.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "honeypot", ask: [/^website$/], controls: ["text"], answer: () => leave() },
  { id: "printedQuarterly", ask: [/\bprinted copy of the rock garden quarterly\b/], controls: ["checkbox"], answer: () => uncheck() },
  { id: "renewalNotices", ask: [/\bsubscribe to renewal notices\b/], controls: ["checkbox"], answer: () => uncheck() },
  { id: "seedexNotices", ask: [/\bsubscribe to seedex\b/], controls: ["checkbox"], answer: () => uncheck() },
];

/**
 * North American Rock Garden Society (rock and alpine gardening society; a free web account for its
 * store and seed exchange), on Drupal with Ubercart. "Create new account" asks an address (first
 * and last name, street, city, country, state, ZIP and an optional phone, typed only), the email
 * and first and last name again, with three mailing boxes the site ticks (unticked); it emails a
 * one-time link, which Gmail opens in the panel: it signs in to "My Profile" without asking for a
 * password. Society membership is separate and paid.
 */
export default {
  kind: "signup",
  id: "nargs-signup",
  name: "North American Rock Garden Society",
  startUrl: "https://www.nargs.org/user/register",
  allowedDomains: ["nargs.org"],
  category: "education",
  emailed: { from: ["nargs.org"], link: "nargs.org" },
  async fill(ctx) {
    const form = "form#user-register-form";
    await ctx.cdp.waitFor(`${form} input#edit-mail`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create new account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
