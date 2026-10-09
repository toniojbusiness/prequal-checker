import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/**
 * Universal Orlando Resort and Universal Studios Hollywood run one create-account app, each on its
 * own account.<resort> domain, signing in through Universal's shared identity server
 * (api.universalparks.com/oidc, "Sign In To Your Account ... New? Create an Account"). The app
 * sends each sign-up with the resort's code (x-resort-area-code) and that resort's offers opt-in,
 * so whether one account covers both resorts isn't known; if it does, the second resort's run
 * stops as "existing-account", which counts as done.
 *
 * Its /signup page is one form: first and last name, Country/Region, a ZIP code (shown once the
 * country is the United States), email, a password, "I have read and agree to the Terms of
 * Service and Privacy Policy." (ticked with the account) and "I would like to receive updates and
 * special offers.", which the site may tick by itself for its home country and which the run
 * leaves as the site has it. "Create Account" creates the account; the site then confirms the
 * email. The app has a reCAPTCHA behind a switch that wasn't on (no reCAPTCHA script on the page
 * at mapping), and the pages carry Akamai's bot manager script; neither showed a check.
 */
export function universalSignup(id: string, name: string, domain: string): SignupAdapter {
  const startUrl = `https://account.${domain}/en/us/signup`;
  return {
    kind: "signup",
    id,
    name,
    startUrl,
    allowedDomains: [domain, "universalparks.com"],
    async fill(ctx) {
      const { cdp } = ctx;
      // A first visit in fresh storage can leave the form unrendered (Orlando's, on 4 of 5 first
      // loads at mapping); loading the page again brought it each time.
      try {
        await cdp.waitFor("input[type=password]", 30_000);
      } catch {
        await cdp.goto(startUrl);
        await cdp.waitFor("input[type=password]", 30_000);
      }
      // One page: "Back" and "Sign In" leave it, so nothing advances.
      return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
    },
  };
}
