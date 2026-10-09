import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { closeSignUpAndSave } from "./families/fanatics";

/** The "Sign in or join us" dialog's Continue, which opens Fanatics ONE's sign-in page. */
const SIGN_IN_CONTINUE = 'button[data-trk-id="login-fan-id-submit"]';

/**
 * The Fanatics ONE box ("Join Fanatics ONE loyalty for Fanatics and agree to Program Terms,
 * FanCash Terms, ...") enrolls the account in the loyalty program, which the account doesn't
 * need ("You can opt out at anytime ... but keep login access"). It starts ticked or not by the
 * visitor's region and is left as it is.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "fanaticsOneLoyalty", ask: [/\bjoin fanatics one loyalty\b/], controls: ["checkbox"], answer: () => leave() },
];

/**
 * Fanatics runs one account across its shops: Fanatics and NFL Shop both sign in through
 * Fanatics ONE (id.fanatics.com), "the same email you use to sign in across Fanatics
 * experiences". MLB Shop and NBA Store still show the storefront platform's own register page,
 * on the same platform and FanCash rewards; NHL Shop (now shop.nhl.com) refused the embedded
 * browser. The account page opens the home page with a "Sign in or join us" dialog, whose
 * Continue opens Fanatics ONE's email-first page. After its Continue, a new email gets "Create
 * your account" (/account/create): first and last name, the email again, a password with a
 * strength meter, the optional Fanatics ONE box and any consent boxes the shop adds, ending in
 * "Create account", which stays greyed out until the form is valid and creates the account.
 * Fanatics then emails a 6-digit code to verify it, handed to the user, or typed by Gmail from
 * the email (see SignupAdapter.emailed). A known email gets
 * "Welcome back" and its sign-in instead. The email box suggests domains as it is typed; the
 * email is kept as typed. The shop's email-offer pop-up is closed before the dialog is used.
 * Fanatics ONE's pages showed Cloudflare's check on 1 of 5 loads, handed to the user.
 */
export default {
  kind: "signup",
  id: "fanatics-signup",
  name: "Fanatics, NFL Shop, MLB Shop, NBA Store, NHL Shop",
  // Redirects to the home page with the sign-in dialog open.
  startUrl: "https://www.fanatics.com/account",
  allowedDomains: ["fanatics.com"],
  emailed: { from: ["fanatics.com"] },
  async fill(ctx) {
    const { cdp } = ctx;
    await cdp.waitFor(SIGN_IN_CONTINUE, 30_000);
    // The offer's dialog would cover the sign-in dialog, and its own Continue subscribes.
    await closeSignUpAndSave(cdp, 3000);
    await cdp.click(SIGN_IN_CONTINUE);
    await cdp.waitUntil(`location.hostname === "id.fanatics.com"`, 30_000, "Fanatics ONE's sign-in page");
    return fillSteps(ctx, {
      next: /^continue$/i,
      submit: /^create account$/i,
      createPage: /^https:\/\/id\.fanatics\.com\/account\/create$/,
      signUp: true,
      questions: QUESTIONS,
      blockers: [{ text: /\benter the 6-digit code\b|\bverify your account by entering the code\b/i, what: "the code Fanatics emailed you", emailed: true }],
      maxSteps: 4,
    });
  },
} satisfies SignupAdapter;
