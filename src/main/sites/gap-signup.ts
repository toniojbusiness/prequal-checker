import { withPasswordRule } from "../adapters/kit/password";
import { submitEmailStep } from "../adapters/kit/signupSteps";
import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../adapters/types";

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
 * The password rule, as the form lists it ("Your password must include: 8 to 24 characters, A
 * number, A lowercase letter, A special character, An uppercase letter"); its box drops a space
 * typed into it, so none may hold one.
 */
const PASSWORD_RULE = /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])(?=.*[^A-Za-z0-9\s])\S{8,24}$/;

/** Gap's page once its bot protection has refused the email lookup: the sign-in page again. */
const REFUSED = `new URLSearchParams(location.search).get("errorCode") === "sessionTimeout"`;

/**
 * Sends the email on and waits for the site's answer: a password box, on its create-account view
 * for a new email or its sign-in form for a known one. The site's bot protection can refuse the
 * lookup (a 403 from api.gap.com, typed key by key or not, at once or after a while): the page
 * then reloads its sign-in page with ?errorCode=sessionTimeout, showing the empty email box again
 * and no message. That goes to the user, named as what it is.
 */
async function enterEmail(ctx: AdapterContext): Promise<void> {
  const { cdp } = ctx;
  await submitEmailStep(ctx, /\bemail\b/i, /^continue$/i);
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (await cdp.evaluate<boolean>(REFUSED)) {
      await ctx.handOff("Gap's bot protection turned down the email lookup, and the page went back to its email box. Enter your email and click Continue in the panel, then click Continue in the sidebar.");
      return;
    }
    if (await cdp.exists('input[type="password"]')) return;
    await cdp.sleep(500);
  }
}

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
 * run unticks only optional marketing boxes, so this is unchanged. The site's bot protection can
 * refuse the email lookup (see enterEmail) or the create request (its 428 replies).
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
    await enterEmail(ctx);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Gap takes only passwords of 8 to 24 characters with a number, a lowercase and an uppercase letter and a special character, and no spaces");
    return fillSteps(run, { next: /^continue$/i, submit: /^create account$/i, signUp: true, questions: QUESTIONS, maxSteps: 4 });
  },
} satisfies SignupAdapter;
