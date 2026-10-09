import { clickLink } from "../adapters/kit/links";
import { check, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Creating the account means accepting all three; the global terms question knows only the
 * first ("I accept Terms & Conditions").
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "termsAgreement", ask: [/^i accept (end user license agreement|privacy policy)\b/], controls: ["checkbox"], answer: () => check() },
];

/**
 * iRobot's sign-in page (/en_US/login) runs SAP Customer Data Cloud (formerly Gigya) screens;
 * its "CREATE ACCOUNT" link (#register) swaps in the create form: first and last name, email,
 * password and its confirmation, country, three required boxes ("I accept Terms & Conditions",
 * "I accept End User License Agreement", "I accept Privacy Policy"), then "Receive news and
 * product updates from iRobot", left as it is. "Create account" creates the account. The form
 * carries an invisible reCAPTCHA, which can turn into a challenge after the click. The order
 * tracker's boxes and the footer's email sign-up are outside the form.
 */
export default {
  kind: "signup",
  id: "irobot-signup",
  name: "iRobot",
  startUrl: "https://www.irobot.com/en_US/login",
  allowedDomains: ["irobot.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="passwordRetype"])';
    await clickLink(ctx.cdp, /^create account$/i, 30_000);
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
