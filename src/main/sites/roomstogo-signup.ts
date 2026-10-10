import { check, type SiteQuestion } from "../adapters/questions";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";
import { clickIfShown } from "../adapters/kit/popups";

const FORM = 'form:has(input[name="firstName"])';

/** Rooms To Go's terms box, which global wording doesn't cover. */
const QUESTIONS: SiteQuestion[] = [
  { id: "termsAgreement", ask: [/^i acknowledge that by creating an account, i am agreeing with the rooms to go terms\b/], controls: ["checkbox"], answer: () => check() },
];

/**
 * Rooms To Go has no create-account address (/account sends a signed-out visitor home): the
 * account dialog opens from the header, through "open menu" and its "Login or Create Account"
 * in the narrow layout the app's panel gets, or "Account menu" and its "Log in or Create Account"
 * in the wide one. The dialog's email page ("Enter Email or Phone Number", "CONTINUE") has a
 * "Create an Account?" button (older builds: "Create Account?") that swaps in the create form:
 * first and last name, a delivery ZIP (required, a plain box), email, a password (8 or more
 * characters with an upper and a lower case letter and a number), a required box acknowledging
 * the Terms and Privacy Notice, which is ticked, and a promotional emails box, left unticked.
 * "CREATE ACCOUNT" stays greyed out until the form is complete. On a first visit the delivery
 * location picker opens over the page with a backdrop that covers the header, closed by a click
 * on the backdrop. The dialog's boxes are drawn as buttons with role="checkbox", each beside a
 * hidden copy for the form. The footer's email and ZIP sign-up is another form, never filled.
 * Its OneTrust cookie banner, which covers the create button, is answered first.
 */
export default {
  kind: "signup",
  id: "roomstogo-signup",
  name: "Rooms To Go",
  startUrl: "https://www.roomstogo.com/",
  allowedDomains: ["roomstogo.com"],
  async fill(ctx) {
    // Its OneTrust cookie banner along the bottom covers the create button, as seen in a real run.
    await declineCookies(ctx.cdp, { oneTrust: true });
    await clickIfShown(ctx.cdp, '[id^="headlessui-popover-backdrop"]', 8000);
    await clickButton(ctx.cdp, /^(open menu|account menu)$/i, 30_000);
    await clickButton(ctx.cdp, /^log ?in or create account$/i);
    // The dialog loads on first use.
    await clickButton(ctx.cdp, /^(need to )?create (an )?account\?$/i, 30_000);
    await ctx.cdp.waitFor(`${FORM} input[name="zipcode"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: FORM, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
