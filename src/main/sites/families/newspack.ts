import { clickIfShown } from "../../adapters/kit/popups";
import { fillSteps } from "../../adapters/stepFiller";
import type { Category } from "../../../shared/categories";
import type { SignupAdapter } from "../../adapters/types";

/** The "Register" dialog, once the email is looked up and found new, and its wording. */
const CONFIRM_DIALOG = "#newspack-my-account__newspack-reader-registration-confirmation .newspack-ui__modal";
const CONFIRM = `${CONFIRM_DIALOG} [data-confirm-register]`;
const CONFIRMING = /\bwe'll create a new account for\b/i;

/**
 * A news site's own Newspack reader account, one per site (its own WordPress user list): the home
 * page opened at #register_modal opens the "Sign in or register" dialog (Newspack's script opens
 * it for that address; the header's account link opens it too), whose email box and "Continue"
 * register a new email as a reader, and the site then emails a code or link to sign in. Its
 * Google button and the password and code boxes a known email gets stay hidden and are never
 * filled. The form carries reCAPTCHA v3 (invisible, nothing to solve).
 */
export function newspackSignup(id: string, name: string, host: string, domain: string, category: Category = "entertainment"): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://${host}/#register_modal`,
    allowedDomains: [domain],
    category,
    async fill(ctx) {
      const form = 'form[data-newspack-recaptcha="newspack_register"]';
      const email = `${form} input[name="npe"]`;
      try {
        await ctx.cdp.waitFor(email, 20_000);
      } catch {
        if (!(await clickIfShown(ctx.cdp, "a[data-newspack-reader-account-link]", 10_000))) throw new Error("The Sign in or register dialog didn't open");
        await ctx.cdp.waitFor(email, 15_000);
      }
      // A site that verifies new readers registers the email on "Continue" itself. Any other only
      // looks the email up there and opens its "Register" dialog over the first ("We'll create a
      // new account for ..."), whose own "Continue" creates the account and signs the reader in.
      const verifies = await ctx.cdp.evaluate<boolean>("!!window.newspack_ras_config?.verify_new_reader_accounts");
      if (verifies) return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, form, maxSteps: 2 });
      // The Register dialog isn't marked as a dialog, so what the page says once "Continue" is
      // clicked would be read from the first one: it is marked as one here, as it shows.
      await ctx.cdp.evaluate(`void document.querySelector("${CONFIRM_DIALOG}")?.setAttribute("role", "dialog")`);
      await ctx.cdp.evaluate(`void document.querySelector("${CONFIRM_DIALOG}")?.setAttribute("aria-modal", "true")`);
      const outcome = await fillSteps(ctx, {
        next: /(?!)/,
        submit: /^continue$/i,
        signUp: true,
        form,
        maxSteps: 2,
        madeText: CONFIRMING,
        existingAccount: /\bsign in by entering the code we sent to\b|\benter your password\b/i,
      });
      if (outcome !== "submitted" || !(await ctx.cdp.exists(CONFIRM))) return outcome;
      ctx.log('The "Register" dialog is open; clicking its "Continue"');
      await ctx.cdp.click(CONFIRM);
      // Signed in, the header's account links read "My Account".
      await ctx.cdp.waitUntil(`[...document.querySelectorAll(".newspack-reader__account-link__label")].some(el => el.textContent.trim() === "My Account")`, 30_000, "the site to sign the new reader in");
      ctx.log("Signed in: the header's account link reads My Account");
      return "submitted";
    },
  };
}
