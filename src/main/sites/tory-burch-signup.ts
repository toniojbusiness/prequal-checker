import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../adapters/types";
import { withPasswordRule } from "../adapters/kit/password";
import { clickIfShown } from "../adapters/kit/popups";

/**
 * The site's password rule (its create-account validation): at least 9 characters with a
 * number, an uppercase and a lowercase letter and a punctuation mark.
 */
const PASSWORD_RULE = /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])(?=.*[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]).{9,}$/;

/**
 * The account drawer's forms, by the names its scripts give them: the first step, the new
 * email's last step ("Eligible"), and the last steps for an email the site knows only from its
 * mailing list or a guest order, which create the account too.
 */
const FORM = ["CreateAccountInitForm", "Eligible", "EligibleSignUp", "IneligibleSignUp", "IneligibleSignUpOptIn"]
  .map((name) => `form[name="${name}"]`)
  .join(", ");

/**
 * For an email that has an account, the drawer's next step asks for its password to sign in
 * ("Welcome back"), with a "SUBMIT" that reads like the new email's create button.
 */
const SIGN_IN = 'form[name="EligibleSignIn"], form[name="Ineligible"]';

/** Tags the close button of the email sign-up pop-up (EmailSignupPopup), if it shows. */
const TAG_POPUP_CLOSE = `(() => {
  const form = document.querySelector('form[name="EmailSignupPopup-Form"]');
  for (let box = form?.parentElement, i = 0; box && i < 8; box = box.parentElement, i++) {
    const close = [...box.querySelectorAll("button")].find(b => !form.contains(b) && /^close$/i.test((b.innerText.trim() || b.getAttribute("aria-label") || b.title || "").trim()));
    if (close) { close.dataset.pqPopupClose = ""; return true; }
  }
  return false;
})()`;

/**
 * Sets aside the page's own dimming layer (a div with an "overlay-" class, drawn on top while a
 * banner or drawer opens) where it covers the account button, so the button can be clicked.
 */
const CLEAR_OVERLAY = `document.querySelectorAll('div[class*="overlay-"]').forEach(el => { if (getComputedStyle(el).position === "fixed" && el.getClientRects().length && !el.querySelector("form")) el.style.pointerEvents = "none"; })`;

/** Closes the email sign-up pop-up, which can open over the page a few seconds in. */
async function closeSignupPopup(ctx: AdapterContext, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  do {
    if (await ctx.cdp.evaluate<boolean>(TAG_POPUP_CLOSE)) {
      await clickIfShown(ctx.cdp, "[data-pq-popup-close]", 2000);
      return;
    }
    await ctx.cdp.sleep(500);
  } while (Date.now() < deadline);
}

/**
 * Tory Burch's account lives in a drawer that the header's "My Account" opens; its "CREATE AN
 * ACCOUNT" swaps in the first step: email, first and last name, and an email updates box the site
 * ticks itself, which is unticked. That step's "CONTINUE" only looks the email up (the drawer's
 * customer eligibility check, a short wait with a spinner, which the run waits out) and picks the
 * next step. For a new email it is "FINISH SETTING UP YOUR ACCOUNT": a password, the country
 * (already the shop's) and, where the site asks for it, the birthday's month and day, ending in
 * "SUBMIT", which creates the account. That step comes from the site's scripts and content
 * (welcome-flow-popup), not from a page seen live. An email that has an account gets a "Welcome
 * back" sign-in instead (see SIGN_IN); one the site knows only from its mailing list or a guest
 * order gets a last step ending in "Create an account". The email sign-up pop-up that can cover
 * the account button is closed.
 */
export default {
  kind: "signup",
  id: "tory-burch-signup",
  name: "Tory Burch",
  startUrl: "https://www.toryburch.com/en-us/",
  allowedDomains: ["toryburch.com"],
  async fill(ctx) {
    const { cdp } = ctx;
    const account = 'button[aria-label="My Account"]';
    await cdp.waitFor(account, 30_000);
    await closeSignupPopup(ctx, 6000);
    // The pop-up can still open later, over the button.
    for (let attempt = 1; ; attempt++) {
      try {
        await cdp.click(account);
        break;
      } catch (err) {
        if (attempt === 3) throw err;
        await closeSignupPopup(ctx, 5000);
        await cdp.evaluate(CLEAR_OVERLAY);
      }
    }
    await clickButton(cdp, /^create an account$/i);
    await cdp.waitFor('form[name="CreateAccountInitForm"] input[name="email"]', 15_000);
    // Another saved password would be refused, so the user picks one for this site.
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Tory Burch takes only passwords of at least 9 characters with a number, an uppercase and a lowercase letter and a punctuation mark");
    return fillSteps(run, {
      next: /^continue$/i,
      submit: /^(submit|create an account)$/i,
      signUp: true,
      form: FORM,
      existingAccount: /\blooks like you (already )?have an account\b/i,
      existingAccountAt: SIGN_IN,
      maxSteps: 4,
      beforePage: (ctx) => closeSignupPopup(ctx, 0),
    });
  },
} satisfies SignupAdapter;
