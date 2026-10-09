import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The birthday box takes only the month and day ("Birthday MM/DD (optional)", five characters). */
const QUESTIONS: SiteQuestion[] = [
  {
    id: "birthMonthDay",
    ask: [/^birthday mm ?\/ ?dd\b/],
    controls: ["text"],
    answer: (p) => text(`${p.dateOfBirth.slice(5, 7)}/${p.dateOfBirth.slice(8, 10)}`),
  },
];

/**
 * Gap, Old Navy, Banana Republic and Athleta share one Gap Inc. account ("If you have an account
 * with any of our family of brands, you can sign in from any Gap Inc. site with this email
 * address"), so one sign-up covers all four. The sign-in page asks for the email first
 * ("Enter Your Email Address", then Continue); the site looks it up and shows a known one
 * "Welcome back!" with its sign-in form, and a new one the create-account view on the same page:
 * first and last name, "Create a Password", an optional mobile number and, for some visitors, an
 * optional birthday, ending in "CREATE ACCOUNT" (the profile UI's bundle, which also names the
 * create button). There is no terms box: creating the account joins the Gap Inc. rewards program
 * and "consent[s] to receive marketing emails" by the click itself, with no box to opt out. The
 * site's bot protection can refuse the email lookup or the create request (its 428 replies).
 */
export default {
  kind: "signup",
  id: "gap-signup",
  name: "Gap, Old Navy, Banana Republic, Athleta",
  startUrl: "https://secure-www.gap.com/my-account/sign-in",
  allowedDomains: ["gap.com"],
  async fill(ctx) {
    // The page shows "Loading" before its email box.
    await ctx.cdp.waitFor('input[name="email"]', 30_000);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^create account$/i, signUp: true, questions: QUESTIONS, maxSteps: 4 });
  },
} satisfies SignupAdapter;
