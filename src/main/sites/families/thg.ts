import { declineCookies } from "../../adapters/kit/cookieBanner";
import { choice, type SiteQuestion } from "../../adapters/questions";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/**
 * THG Ingenuity's stores ask a required email-list question ("Love discovering what's new? Join
 * our email list...", "From time to time we would like to send you emails...") as a radio pair
 * named marketingConsent, "Yes please" or "No thanks", whose wording the global marketing
 * questions miss: answered No thanks.
 */
export const THG_QUESTIONS: SiteQuestion[] = [{ id: "marketingChoice", ask: [/\bmarketingconsent\b/], controls: ["radio"], answer: () => choice(/^no\b|no,? thanks?/i) }];

/**
 * A THG Ingenuity store's sign-up (Dermstore, LOOKFANTASTIC): each store keeps
 * accounts of its own. Its /account/register form, drawn by script, asks for the name, email and
 * password twice each, an optional birth date, referrer code and phone, and the email-list
 * question; "Create Account" makes the account. A OneTrust banner, which covers the create
 * button, is answered first.
 */
export function thgSignup(id: string, name: string, domain: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/account/register`,
    allowedDomains: [domain],
    async fill(ctx) {
      await ctx.cdp.waitFor('input[type="password"]', 30_000);
      // Their OneTrust banner covers the create button until answered.
      await declineCookies(ctx.cdp, { oneTrust: true });
      // One page, so there is never a button to advance with.
      return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: THG_QUESTIONS, maxSteps: 2 });
    },
  };
}
