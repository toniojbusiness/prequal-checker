import { withPasswordRule } from "../adapters/kit/password";
import { check, choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/**
 * Its labels name boxes by ids the boxes don't have, so its date of birth lists are known only by
 * their names (SelectedMonth, SelectedDay, SelectedYear): "Join Unity" stays greyed out, with "You
 * must be 18 or older to join", until they are picked. Its terms box isn't marked required, but
 * "Accept the terms to join Unity": Join Unity stays greyed out until it is ticked.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "termsAgreement", ask: [/\bconsentterms\b/], controls: ["checkbox"], answer: () => check() },
  { id: "birthMonth", ask: [/\bselectedmonth\b/], controls: ["select"], answer: (p) => choice(new RegExp(`^${MONTHS[Number(p.dateOfBirth.slice(5, 7)) - 1]}$`, "i")) },
  { id: "birthDay", ask: [/\bselectedday\b/], controls: ["select"], answer: (p) => choice(new RegExp(`^0?${Number(p.dateOfBirth.slice(8, 10))}$`)) },
  { id: "birthYear", ask: [/\bselectedyear\b/], controls: ["select"], answer: (p) => choice(new RegExp(`^${p.dateOfBirth.slice(0, 4)}$`)) },
];

/**
 * Unity by Hard Rock's own site (its loyalty program for casinos, hotels and cafes): names,
 * address, birth date, phone, email, password twice, a terms box and a marketing box, unticked;
 * "Join Unity" makes the free membership.
 */
export default {
  kind: "signup",
  id: "hardrock-unity-signup",
  name: "Unity by Hard Rock",
  startUrl: "https://unity.hardrock.com/sign-up",
  allowedDomains: ["hardrock.com"],
  // Its verification email comes from unitybyhardrock.com (2026-10-12: one on each profile).
  emailed: { from: ["hardrock.com", "unitybyhardrock.com"], link: "hardrock.com" },
  async fill(ctx) {
    await ctx.cdp.waitFor('form#CreateAccountForm input#confirmation', 30_000);
    // One page, so there is never a button to advance with.
    // Its script (accountsb.js, read 2026-10-18): 8 to 20 characters, a capital, a small letter, a
    // digit and one of !@#$%&*, and none of `~^()_-+={}[]|\:;"'<>,.?/ (the page says "1 special
    // character (!@#$%*)", but its check takes & too).
    const run = withPasswordRule(ctx, /^(?=.*[!@#$%&*])(?=.*\d)(?=.*[a-z])(?=.*[A-Z])(?!.*[`~^()_\-+={}[\]|\\:;"'<>,.?/]).{8,20}$/, "Unity by Hard Rock takes only passwords of 8 to 20 characters with a digit, a capital, a small letter and one of !@#$%&*, and none of `~^()_-+={}[]|\\:;\"'<>,.?/");
    return fillSteps(run, { next: /(?!)/, submit: /^join unity$/i, signUp: true, questions: QUESTIONS, form: 'form#CreateAccountForm', maxSteps: 2 });
  },
} satisfies SignupAdapter;
