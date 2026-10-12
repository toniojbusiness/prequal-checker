import { choice, text, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * Its date of birth is a year and a month list and a day box whose labels are mixed up (the month
 * list's reads "Year 2026 2025 ..."), so they are known by their names.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "birthYear", ask: [/\bbirthyear\b/i], controls: ["select"], answer: (p) => (p.dateOfBirth ? choice(new RegExp(`^${p.dateOfBirth.slice(0, 4)}$`)) : null) },
  { id: "birthMonth", ask: [/\bbirthmonth\b/i], controls: ["select"], answer: (p) => (p.dateOfBirth ? choice(new RegExp(`^${MONTHS[Number(p.dateOfBirth.slice(5, 7)) - 1]}$`, "i")) : null) },
  { id: "birthDay", ask: [/\bbirthdate\b/i], controls: ["text"], answer: (p) => (p.dateOfBirth ? text(String(Number(p.dateOfBirth.slice(8, 10)))) : null) },
];

/**
 * American Red Cross Blood Donor, on its own site: "Create My Account" is one form with the email,
 * date of birth, an optional donor ID (left empty), first and last name, ZIP, a username and the
 * password. "Continue" creates the free donor account.
 */
export default {
  kind: "signup",
  id: "redcrossblood-signup",
  name: "American Red Cross Blood Donor",
  startUrl: "https://www.redcrossblood.org/give.html/create-my-account",
  allowedDomains: ["redcrossblood.org"],
  category: "health",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
