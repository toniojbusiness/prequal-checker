import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { handOffIfBlocked } from "../adapters/guards";

/** The email sign-up form, apart from the header's own "SIGN UP" button. */
const FORM = "form:has(#notification-checkbox)";

/** The step after "Sign up": "Now add a username", one "Username" box and "Create Username". */
const USERNAME_FORM = 'form:has(input[name="username"])';

/**
 * Grailed's sign-up page offers Google, Facebook and Apple, and "CREATE ACCOUNT WITH EMAIL",
 * which shows the email form: email and password, an optional "Sign up for email to access
 * sales, exclusive drops & more" box (left unticked), ending in "Sign up", which runs an
 * invisible reCAPTCHA (it can raise a challenge for the user) and creates the account. The
 * page says "By creating an account, I accept Grailed's Terms of Service": there is no terms
 * box. Grailed then says "Congratulations, we've created your Grailed account! Now add a
 * username" and emails a link to confirm the email. The username is the profile's, sent with
 * "Create Username" (the site's scripts check nothing before sending it); without one, or when the
 * site refuses it ("Username is taken.", "Please don't use offensive words."), it goes to the
 * user. A known email is signed in with the password typed instead. Cloudflare's check replaced
 * the page on 1 of 4 loads, handed to the user.
 * Once it is sent, Gmail opens the emailed link in the panel (see SignupAdapter.emailed).
 */
export default {
  kind: "signup",
  id: "grailed-signup",
  name: "Grailed",
  startUrl: "https://www.grailed.com/users/sign_up",
  allowedDomains: ["grailed.com"],
  emailed: { from: ["grailed.com"], link: "grailed.com" },
  async fill(ctx) {
    const { cdp } = ctx;
    await handOffIfBlocked(ctx);
    // The sign-up page sends a browser signed in to Grailed on to its home page, as seen in a real
    // run after its account was made: there is nothing to create.
    if ((await cdp.evaluate<string>("location.pathname")) === "/") {
      ctx.log("Grailed opened its home page, signed in, so there is an account and nothing to create");
      return "existing-account";
    }
    await clickButton(cdp, /^create account with email$/i, 30_000);
    await cdp.waitFor(`${FORM} #password`, 15_000);
    // One page, so there is never a button to advance with. Without a saved username, the
    // username step after "Sign up" goes to the user.
    const { username } = ctx.profile;
    const created = await fillSteps(ctx, {
      next: /(?!)/,
      submit: /^sign up$/i,
      signUp: true,
      form: FORM,
      blockers: username ? [] : [{ selector: 'input[name="username"]', what: "a username for your Grailed account" }],
      maxSteps: 2,
    });
    if (created !== "submitted" || !username) return created;
    try {
      await cdp.waitFor(USERNAME_FORM, 15_000);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") throw err;
      ctx.log("Grailed didn't ask for a username after Sign up");
      return created;
    }
    return fillSteps(ctx, { next: /(?!)/, submit: /^create username$/i, signUp: true, form: USERNAME_FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
