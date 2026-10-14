import { withPasswordRule } from "../adapters/kit/password";
import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The site's password rule, from what it says when it turns one down: no spaces, a capital, a
 * lower-case letter and a digit, 8 or more characters, and one of @ # - +.
 */
const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[@#+-])\S{8,}$/;

/** "Name(s)" is the first name, beside "Lastname(s)". */
const QUESTIONS: SiteQuestion[] = [{ id: "firstName", ask: [/^name\(s\)/], controls: ["text"], answer: (p) => text(p.firstName) }];

/**
 * Ultramar (ferries from Cancún and Playa del Carmen to Isla Mujeres and Cozumel), on its own
 * Laravel site: the English /en/register asks name(s), last name(s), the email and the password
 * twice; "Register" creates the account (tickets are bought separately).
 */
export default {
  kind: "signup",
  id: "ultramar-signup",
  name: "Ultramar",
  startUrl: "https://www.ultramarferry.com/en/register",
  allowedDomains: ["ultramarferry.com"],
  category: "travel",
  async fill(ctx) {
    const form = 'form[action$="/register"]';
    await ctx.cdp.waitFor(`${form} #password_confirmation`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Ultramar takes only passwords of 8 or more characters, no spaces, with a capital, a lower-case letter, a digit and one of @ # - +");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2, questions: QUESTIONS });
  },
} satisfies SignupAdapter;
