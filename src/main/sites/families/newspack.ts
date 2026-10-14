import { clickIfShown } from "../../adapters/kit/popups";
import { fillSteps, type FillOutcome } from "../../adapters/stepFiller";
import type { Category } from "../../../shared/categories";
import type { AdapterContext, SignupAdapter } from "../../adapters/types";

/** The "Register" dialog, once the email is looked up and found new, and its wording. */
const CONFIRM_DIALOG = "#newspack-my-account__newspack-reader-registration-confirmation .newspack-ui__modal";
const CONFIRM = `${CONFIRM_DIALOG} [data-confirm-register]`;
const CONFIRMING = /\bwe'll create a new account for\b/i;

/** The close button of a Newspack Campaigns prompt (its overlay or inline lightbox). */
const CAMPAIGN_CLOSE = ".newspack-popup-container .newspack-lightbox__close, .newspack-lightbox .newspack-lightbox__close";

/** Closes a Newspack Campaigns prompt that opens over the dialog as a step starts. */
const beforePage = async ({ cdp }: AdapterContext) => {
  await clickIfShown(cdp, CAMPAIGN_CLOSE, 500);
};

/** The "Sign in or register" dialog once Newspack has opened it; until then its markup sits in the page unseen. */
const OPEN_DIALOG = '.newspack-reader-auth-modal[data-state="open"]';

/**
 * Opens the "Sign in or register" dialog. Its markup is in the page from the start, unseen (its
 * box takes nothing and its buttons read nothing), and only Newspack's reader script opens it,
 * which can start 15 seconds or more after the page. A Campaigns prompt (a newsletter or donation
 * offer) opens as that script starts, while nothing else is open: it is closed, and the dialog
 * waited for, from #register_modal or else from the header's account link. Once the dialog is
 * open, Newspack holds every other prompt back.
 */
async function openDialog(ctx: AdapterContext): Promise<void> {
  await ctx.cdp.waitUntil("!!window.newspackReaderActivation?.overlays", 60_000, "the site's reader accounts to start");
  const deadline = Date.now() + 30_000;
  let clicked = false;
  while (!(await ctx.cdp.exists(OPEN_DIALOG))) {
    if (Date.now() > deadline) throw new Error("The Sign in or register dialog didn't open");
    if (await clickIfShown(ctx.cdp, CAMPAIGN_CLOSE, 1000)) ctx.log("Closed a Newspack Campaigns prompt");
    else if (!clicked && Date.now() > deadline - 25_000) clicked = await clickIfShown(ctx.cdp, "a[data-newspack-reader-account-link]", 1000);
  }
  // A prompt that opened as the dialog did.
  if (await clickIfShown(ctx.cdp, CAMPAIGN_CLOSE, 1000)) ctx.log("Closed a Newspack Campaigns prompt");
}

/**
 * Once the account is sent: the site signs the new reader in, and the header's account links
 * read "My Account". Required where nothing else says the account was made (`must`).
 */
async function signedIn(ctx: AdapterContext, outcome: FillOutcome, must = false): Promise<FillOutcome> {
  if (outcome !== "submitted") return outcome;
  const reads = `[...document.querySelectorAll(".newspack-reader__account-link__label")].some(el => el.textContent.trim() === "My Account")`;
  try {
    await ctx.cdp.waitUntil(reads, 30_000, "the site to sign the new reader in");
    ctx.log("Signed in: the header's account link reads My Account");
  } catch (err) {
    if (must) throw err;
  }
  return outcome;
}

/**
 * A news site's own Newspack reader account, one per site (its own WordPress user list): the home
 * page opened at #register_modal opens the "Sign in or register" dialog (openDialog), whose email
 * box and "Continue" register a new email as a reader, and the site then emails a code or link to
 * sign in. Its Google button and the password and code boxes a known email gets stay hidden and
 * are never filled. The form carries reCAPTCHA v3 (invisible, nothing to solve).
 */
export function newspackSignup(id: string, name: string, host: string, domain: string, category: Category = "entertainment"): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://${host}/#register_modal`,
    allowedDomains: [domain],
    category,
    // The code a site that verifies new readers emails to sign them in, from its own domain.
    emailed: { from: [domain] },
    async fill(ctx) {
      // The dialog's own form, not a registration block in the page that carries the same marking.
      const form = '.newspack-reader-auth-modal form[data-newspack-recaptcha="newspack_register"]';
      await openDialog(ctx);
      // A site that verifies new readers registers the email on "Continue" itself. Any other only
      // looks the email up there and opens its "Register" dialog over the first ("We'll create a
      // new account for ..."), whose own "Continue" creates the account and signs the reader in.
      const verifies = await ctx.cdp.evaluate<boolean>("!!window.newspack_ras_config?.verify_new_reader_accounts");
      if (verifies) return signedIn(ctx, await fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, form, maxSteps: 3, beforePage }));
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
        beforePage,
        madeText: CONFIRMING,
        existingAccount: /\bsign in by entering the code we sent to\b|\benter your password\b/i,
      });
      if (outcome !== "submitted" || !(await ctx.cdp.exists(CONFIRM))) return outcome;
      ctx.log('The "Register" dialog is open; clicking its "Continue"');
      await ctx.cdp.click(CONFIRM);
      return signedIn(ctx, "submitted", true);
    },
  };
}
