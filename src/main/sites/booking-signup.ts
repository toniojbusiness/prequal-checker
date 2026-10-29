import { handOffIfBlocked, type SiteBlocker } from "../adapters/guards";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { submitEmailStep } from "../adapters/kit/signupSteps";

/**
 * AWS WAF's puzzle, which the site's scripts draw (AwsWafCaptcha.renderCaptcha) when its email
 * or code step answers "showAWSCaptcha". Its wording is inside the element's shadow root.
 */
const BLOCKERS: SiteBlocker[] = [{ selector: "awswaf-captcha", what: "a puzzle to prove you're human" }];

/** The site's own wording for an email it knows, on its create-account steps. */
const EXISTING_ACCOUNT = /\balready have an? (booking\.com )?account registered (with|to) this email\b/i;

/**
 * Page-side: which step the account pages (a single-page app, one path per step) are on, or ""
 * while on the email step or one not known here.
 */
const STEP = `(() => {
  if (location.hostname !== "account.booking.com") return "away";
  const path = location.pathname.replace(/\\/$/, "");
  if (path === "/otp/email-code") return "code";
  if (path.startsWith("/register/consent")) return "consent";
  if (path === "/register/password") return "register";
  return path.startsWith("/sign-in/") ? "sign-in" : "";
})()`;

/**
 * The emailed code, from the subject: capital letters and digits, which the default (digits
 * only) never finds.
 */
const CODE = /\b([A-Z0-9]{6}) is your verification code\b/;

/**
 * Booking.com signs in and creates accounts from one page at account.booking.com/sign-in,
 * "Sign in or create an account": an email box and "Continue with email" (the other buttons are
 * social sign-ins). Booking Holdings' KAYAK and Priceline keep accounts of their own. The page's
 * scripts send the email to the account service, which answers with the next step's path:
 * - /otp/email-code, "Verify your email address": a 6-character code it emails, for a new email
 *   and a known one alike, so even a test run emails a code. The code mixes capital letters and
 *   digits, and the email's subject carries it ("Booking.com - <code> is your verification
 *   code"), which is where Gmail reads it from (see CODE). The six boxes go to the user, or
 *   Gmail types the code from the email (see SignupAdapter.emailed). Their
 *   "Verify email" counts as the create button, so a test run stops on it: past it a new email
 *   goes on to the steps below, which create the account and which a real run completes.
 * - /register/consent (in the US, "Enjoy instant discounts with Genius, our free loyalty
 *   program": "By creating a Booking.com account, you consent to being enrolled in our free
 *   loyalty program", no box to tick) and its "Continue", which creates the account.
 * - /register/password, "Create password": "Create password" and "Confirm password" (at least 8
 *   characters), and "Create account" (or "Create account and sign in"). Some markets get it
 *   instead of the code, some after it.
 * - /sign-in/password ("Enter your password") and the other /sign-in/ steps: the email has an
 *   account, which ends the run. A known email can also go straight from the code to the site,
 *   signed in, with no create step between: that is an existing account too.
 * AWS WAF can ask for a puzzle on the email and code steps, which goes to the user. The
 * consent, password and code pages are mapped from the site's scripts and wording, not seen:
 * reaching them means sending the email.
 */
export default {
  kind: "signup",
  id: "booking-signup",
  name: "Booking.com",
  startUrl: "https://account.booking.com/sign-in",
  allowedDomains: ["booking.com", "bstatic.com"],
  testRunSideEffect: "emails a 6-character code to your email",
  emailed: { from: ["booking.com"], code: CODE },
  async fill(ctx) {
    const { cdp } = ctx;
    await submitEmailStep(ctx, /\busername\b/, /^continue with email$/i);
    // The lookup answers asynchronously, and the next step is drawn after it.
    const deadline = Date.now() + 45_000;
    let step = "";
    while (!(step = await cdp.evaluate<string>(STEP))) {
      await handOffIfBlocked(ctx, BLOCKERS);
      if (Date.now() > deadline) {
        await ctx.handOff("Booking.com didn't move on from its email step. Go on to its next step in the panel, then click Continue in the sidebar.");
        step = await cdp.evaluate<string>(STEP);
        break;
      }
      await cdp.sleep(500);
    }
    if (step === "sign-in" || step === "away") {
      ctx.log("The site already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    if (step === "code") {
      const outcome = await fillSteps(ctx, { next: /(?!)/, submit: /^verify email$/i, signUp: true, maxSteps: 2, blockers: BLOCKERS });
      if (outcome !== "submitted") return outcome;
      const until = Date.now() + 30_000;
      while ((step = await cdp.evaluate<string>(STEP)) === "code" && Date.now() < until) await cdp.sleep(500);
      if (step === "sign-in" || step === "away") {
        ctx.log("The code signed in to an account the site already has, so there is nothing to create");
        return "existing-account";
      }
    }
    // The steps that create the account, in whichever order the site asks for them.
    for (let pass = 0; pass < 2 && (step === "consent" || step === "register"); pass++) {
      const submit = step === "consent" ? /^continue$/i : /^create account( and sign in)?$/i;
      const outcome = await fillSteps(ctx, { next: /(?!)/, submit, signUp: true, maxSteps: 2, blockers: BLOCKERS, existingAccount: EXISTING_ACCOUNT });
      if (outcome !== "submitted") return outcome;
      const from = step;
      const until = Date.now() + 20_000;
      while ((step = await cdp.evaluate<string>(STEP)) === from && Date.now() < until) await cdp.sleep(500);
    }
    return "submitted";
  },
} satisfies SignupAdapter;
