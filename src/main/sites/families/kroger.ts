import { clickLink } from "../../adapters/kit/links";
import { submitEmailStep } from "../../adapters/kit/signupSteps";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/** A copy of `re` that matches a button's text only where `allowed(text)` says so too. */
function gated(re: RegExp, allowed: (text: string) => boolean): RegExp {
  const copy = new RegExp(re.source, re.flags);
  copy.test = (text: string) => allowed(text) && RegExp.prototype.test.call(copy, text);
  return copy;
}

/**
 * The Kroger Co.'s banners sign in on one Azure AD B2C tenant at login.kroger.com (policy
 * b2c_1a__ciam_signin_signup), each with its own branding. A banner's /signin redirects there,
 * to "Sign in to your existing <banner> account", whose "Create an Account" link opens a
 * numbered sign-up journey ("Step 1 of 6" for Kroger and Fred Meyer, "Step 1 of 8" for Harris
 * Teeter). Step 1 is the email alone: "Send Verification Code" emails a one-time code, which the
 * user enters. The steps after it (password, name, and whatever the banner asks, such as a
 * Shopper's Card or a preferred store) are unseen here, since reaching them takes the code.
 *
 * Step 1 is answered before fillSteps: the page carries an empty code box from the start, which
 * the run would otherwise hand to the user before the email is in. "Verify Code" sends the
 * code the user typed on. B2C's own button on each step reads "Continue", the last step's too,
 * so "Continue" (or "Next") moves on only before the last step of the "Step N of M" the page
 * shows, and creates the account on the last one, as "Create Account" would. A step without
 * that line gets neither, so its button goes to the user rather than risk creating the account.
 */
export function krogerSignup(id: string, name: string, domain: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/signin`,
    allowedDomains: domain === "kroger.com" ? [domain] : [domain, "kroger.com"],
    testRunSideEffect: "emails you a verification code",
    async fill(ctx) {
      // The sign-in page takes a few seconds to load from login.kroger.com.
      await clickLink(ctx.cdp, /^create an account$/i, 45_000);
      await submitEmailStep(ctx, /\bemail\b/i, /^send verification code$/i);
      let step = { at: 0, of: 0 };
      const beforeLast = () => step.at > 0 && step.at < step.of;
      const last = () => step.at > 0 && step.at === step.of;
      return fillSteps(ctx, {
        next: gated(/^(verify code|continue|next)$/i, (text) => /^verify code$/i.test(text) || beforeLast()),
        skip: /^skip( for now)?$/i,
        submit: gated(/^(create (an )?account|continue)$/i, (text) => !/^continue$/i.test(text) || last()),
        signUp: true,
        maxSteps: 10,
        async beforePage(_ctx, scan) {
          const shown = /\bstep (\d+) of (\d+)\b/i.exec(scan.text);
          step = shown ? { at: Number(shown[1]), of: Number(shown[2]) } : { at: 0, of: 0 };
        },
      });
    },
  };
}
