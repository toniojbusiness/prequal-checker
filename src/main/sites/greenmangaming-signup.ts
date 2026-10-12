import { choice, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its birthday is three unlabelled lists (DD, MM, YY) of two-digit days and months and four-digit years, known by their names. */
const QUESTIONS: SiteQuestion[] = [
  { id: "birthDay", ask: [/\bday\b/i], controls: ["select"], answer: (p) => (p.dateOfBirth ? choice(new RegExp(`^${p.dateOfBirth.slice(8, 10)}$`)) : null) },
  { id: "birthMonth", ask: [/\bmonth\b/i], controls: ["select"], answer: (p) => (p.dateOfBirth ? choice(new RegExp(`^${p.dateOfBirth.slice(5, 7)}$`)) : null) },
  { id: "birthYear", ask: [/\byear\b/i], controls: ["select"], answer: (p) => (p.dateOfBirth ? choice(new RegExp(`^${p.dateOfBirth.slice(0, 4)}$`)) : null) },
];

/**
 * Green Man Gaming (game store), on its own site: a free account from a username, the email, a
 * password, birthday, a terms box (ticked) and a vouchers box (unticked). "Register" creates it.
 */
export default {
  kind: "signup",
  id: "greenmangaming-signup",
  name: "Green Man Gaming",
  startUrl: "https://www.greenmangaming.com/register/",
  allowedDomains: ["greenmangaming.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
