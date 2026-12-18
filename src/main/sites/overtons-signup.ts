import { enterEmail } from "../adapters/kit/emailFirst";
import { text, uncheck, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its phone box draws every number as "1-000-000-0000", the 1 its own: the number is typed with
 * that 1 before it, so the box shows what was typed. Its box opting in to promotional emails from
 * "the Camping World and Good Sam family of brands" ("By checking this box and clicking Create
 * Account, I opt-in ..."), which the form leaves optional: unticked.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "phone", ask: [/\bphonenumber\b/, /^phone number\b/], controls: ["text"], answer: (p) => text(`1${p.phone.replace(/\D/g, "").slice(-10)}`) },
  { id: "promotionalEmails", ask: [/\bemsquestion\b/, /\bopt-?in to receive promotional\b/], controls: ["checkbox"], answer: () => uncheck() },
];

/**
 * Overton's (boating and watersports gear; Camping World's). Since December 2026 its register page
 * opens Camping World's shared sign-in (customersso.rvs.com): "One account. Every brand", the same
 * account at Camping World, Good Sam, RV Magazine, RVs.com, WildSam, The House and Overton's. Its
 * first page, "Sign in or create an account", takes the email; after Continue a new email gets
 * "Create an account" ("No account found for ..."): first and last name, ZIP, phone (required)
 * and one password (8 or more characters with an uppercase letter, among its rules), beside the
 * promotional emails box; "Create Account" makes the account. A known email gets its sign-in instead.
 */
export default {
  kind: "signup",
  id: "overtons-signup",
  name: "Overton's, Camping World, Good Sam, The House, RVs.com, RV Magazine, WildSam",
  startUrl: "https://www.overtons.com/account-login?action=register",
  allowedDomains: ["overtons.com", "rvs.com"],
  category: "retail-sports",
  async fill(ctx) {
    const email = await enterEmail(ctx, {
      email: "input#emailInput",
      button: /^continue$/i,
      newEmail: /\bno account found\b/i,
      // The email page never says "password"; the create form does, and is told first.
      knownEmail: /\bwelcome back\b|\bpassword\b/i,
    });
    if (email === "existing-account") {
      ctx.log("Overton's already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    const form = "form#account-creation";
    await ctx.cdp.waitFor(`${form} input#password`, 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
