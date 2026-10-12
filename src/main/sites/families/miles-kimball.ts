import { clickButton, fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/** The create form, told from the sign-in form beside it by its password confirmation box. */
const FORM = 'form:has(input[name="PasswordConfirmation"])';

/** A dialog's backdrop on screen (one faded out can stay in the page). */
const BACKDROP = `[...document.querySelectorAll(".modal-backdrop")].some((el) => el.getClientRects().length > 0 && getComputedStyle(el).opacity !== "0")`;

/** The "Privacy and Cookie Policy" dialog, waiting for a choice. */
const COOKIE_DIALOG = `/Privacy and Cookie Policy/.test(document.body.innerText) && ${BACKDROP}`;

/**
 * Miles Kimball's storefronts (Miles Kimball, Walter Drake, Easy Comforts, Collections Etc.) run
 * one platform, each with its own accounts. Each one's /login-page holds the sign-in form and,
 * under "Don't have account?", the create form: first and last name, email, "Create Password" and
 * "Reenter to Confirm Password". Its "Create Account" makes the account. The page loads reCAPTCHA
 * v3, which scores the visit and asks nothing. Its "Privacy and Cookie Policy" dialog, with a
 * backdrop that covers the create button, offers "Manage Preferences", "Accept All" and "Close",
 * no reject button: it is closed.
 */
export function milesKimballSignup(id: string, name: string, domain: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/login-page`,
    allowedDomains: [domain],
    // Named as the brand names itself, rather than after this file.
    platform: "Miles Kimball",
    async fill(ctx) {
      const { cdp } = ctx;
      await cdp.waitFor(`${FORM} input[name="FirstName"]`, 30_000);
      // Its cookie dialog, which can open a few seconds in, is closed without a choice, so no
      // optional cookie is agreed to.
      const shown = await cdp.waitUntil(COOKIE_DIALOG, 8000, "the cookie dialog").then(() => true, () => false);
      if (shown) await clickButton(cdp, /^close$/i);
      await cdp.waitUntil(`!(${BACKDROP})`, 10_000, "the cookie dialog to close");
      // One form, so there is never a button to advance with.
      return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: FORM, maxSteps: 2 });
    },
  };
}
