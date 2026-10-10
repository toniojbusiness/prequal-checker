import type { SiteQuestion } from "../adapters/questions";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";
import { enterEmail } from "../adapters/kit/emailFirst";

/** The home park the account is tied to (custom:parkid): the user's own pick. */
const QUESTIONS: SiteQuestion[] = [
  { id: "homePark", ask: [/home park/], controls: ["text", "select", "radio"], answer: () => null },
];

/**
 * Six Flags Entertainment (Six Flags and the former Cedar Fair parks: knotts.com and
 * cedarpoint.com now open sixflags.com/knotts and /cedarpoint) has one account for every park,
 * one Amazon Cognito user pool whose home park is only a profile field. A park page's "Login /
 * Sign Up" opens a dialog asking for an email ("If we find an account associated with your
 * email, we'll request your password"); its "Submit" looks the email up behind an invisible
 * reCAPTCHA. A new email gets "Email Not Found" ("... not associated with an account") and a
 * "Sign Up" button, as seen live in October 2026, which opens "Create An Account" ("Enter your information below to create your
 * account."): first and last name, birthday (14 or older), "Select Home Park*", country and
 * state, an optional phone (only the SMS box requires one), a password of 8 or more characters
 * with a capital, a lowercase letter, a number and a symbol, its confirmation, and the optional
 * newsletter and SMS boxes, which are left as they are. Its "Create Account" button stays greyed
 * out until the form is valid, and creates the account; the site then emails a verification code
 * for its next step, which Gmail types from the email (see SignupAdapter.emailed) or the user. A known email gets "Enter Your Password" instead; an older account the site
 * makes reset its password gets a code emailed right away and its reset step. The create form
 * was mapped from the site's scripts: the explorer can't type the email to reach it.
 */
export default {
  kind: "signup",
  id: "six-flags-signup",
  name: "Six Flags, Cedar Point and Knott's Berry Farm",
  startUrl: "https://www.sixflags.com/magicmountain",
  allowedDomains: ["sixflags.com"],
  emailed: { from: ["sixflags.com"] },
  async fill(ctx) {
    const { cdp } = ctx;
    await declineCookies(cdp);
    await clickButton(cdp, /^login \/ sign up$/i, 30_000);
    const email = await enterEmail(ctx, {
      email: 'input[name="email"]',
      button: /^submit$/i,
      // Or, as seen in October 2026, "Email Not Found" with a "Sign Up" button that opens the form.
      newEmail: /enter your information below to create your account|\bemail not found\b|\bnot associated with an account\b/i,
      knownEmail: /enter your password|verification code/i,
    });
    if (email === "existing-account") {
      ctx.log("Six Flags already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    if (!(await cdp.exists('input[name="firstName"]'))) await clickButton(cdp, /^sign up$/i, 15_000);
    await cdp.waitFor('input[name="firstName"]', 15_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
