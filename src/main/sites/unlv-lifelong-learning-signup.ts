import { withPasswordRule } from "../adapters/kit/password";
import { check, choice, leave, text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * How you heard of it (Google) and the country (United States) are the site's own lists; its
 * birthdate is three boxes (month, day, year), the last two labelled only "/"; the NSHE ID, needs
 * box and 16 interest boxes are left empty, and "Skip Email Updates" and "Skip Mail Updates" are
 * ticked, so nothing is mailed.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "howDidYouHear", ask: [/\blstlearnedabout\b/, /^source\b/], controls: ["select"], answer: () => choice(/^google$/i) },
  { id: "country", ask: [/\btxtnmcntry\b/], controls: ["select"], answer: () => choice(/^united states$/i) },
  { id: "birthMonth", ask: [/\btxtbmo\b/], controls: ["text"], answer: (p) => (p.dateOfBirth ? text(p.dateOfBirth.slice(5, 7)) : null) },
  { id: "birthDay", ask: [/\btxtbday\b/], controls: ["text"], answer: (p) => (p.dateOfBirth ? text(p.dateOfBirth.slice(8, 10)) : null) },
  { id: "birthYear", ask: [/\btxtbyr\b/], controls: ["text"], answer: (p) => (p.dateOfBirth ? text(p.dateOfBirth.slice(0, 4)) : null) },
  { id: "nsheId", ask: [/^nshe id\b/, /\btxtnmcode2\b/], controls: ["text"], answer: () => leave() },
  { id: "supportNeeds", ask: [/^accessibility or support needs\b/], controls: ["text"], answer: () => leave() },
  { id: "skipMailings", ask: [/^skip (e-?mail|mail) updates\b/], controls: ["checkbox"], answer: () => check() },
  { id: "interests", ask: [/(^|\| )_[a-z]{2,3}( \||$)/], controls: ["checkbox"], answer: () => leave() },
];

/**
 * UNLV Lifelong Learning (the University of Nevada, Las Vegas' non-credit classes), on ACEweb. Its
 * new-account page is one form: email, a password (8 to 20 characters, no spaces) twice, how you
 * heard of it, first and last name, street address, city, state, ZIP code, country, phone (typed
 * only), birthdate, employment status and education; "Add Account" makes the free account. Classes
 * are paid separately.
 */
export default {
  kind: "signup",
  id: "unlv-lifelong-learning-signup",
  name: "UNLV Lifelong Learning",
  startUrl: "https://register.edoutreach.unlv.edu/wconnect/Person.awp?Mode=SIGNUP",
  allowedDomains: ["edoutreach.unlv.edu"],
  category: "education",
  async fill(ctx) {
    const form = "form#form1";
    await ctx.cdp.waitFor(`${form} input#txtpwd2`, 30_000);
    const run = withPasswordRule(ctx, /^\S{8,20}$/, "UNLV Lifelong Learning takes only passwords of 8 to 20 characters without spaces");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^add account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
