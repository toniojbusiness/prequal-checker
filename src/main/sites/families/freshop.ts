import { declineCookies, type CookieBanner } from "../../adapters/kit/cookieBanner";
import { clickLink } from "../../adapters/kit/links";
import { choice, QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../../adapters/questions";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

const FORM = 'form:has(input[name="fp-input-password"])';

/**
 * Its required store, a list of the grocer's stores, none in Nevada: the first listed (any listed
 * store does, the captain's rule where none is in Nevada).
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "store", ask: [/^store selection\b/], controls: ["select"], answer: () => choice(/\S/) },
  // "Enter Your Address One" and "... Two", which the global address questions don't read.
  { ...GLOBAL_QUESTIONS.find((q) => q.id === "addressLine1")!, ask: [/\bfp-input-address_1\b/] },
  { ...GLOBAL_QUESTIONS.find((q) => q.id === "addressLine2")!, ask: [/\bfp-input-address_2\b/] },
];

/**
 * Grocers on Freshop's storefront (its boxes named fp-input-...), each with its own accounts
 * (Russ's Market; Harvest Fare's answered "No authentication provider configured"): the My Account page's create link opens "Create Account" (name,
 * email twice, password twice, a store, and on some an address and phone); "Create Account"
 * creates the account. A cookie banner is declined (`cookies` where its wording is the store's own).
 */
export function freshopSignup(id: string, name: string, startUrl: string, createLink: RegExp, cookies: CookieBanner = {}): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl,
    allowedDomains: [new URL(startUrl).hostname.split(".").slice(-2).join(".")],
    category: "retail-food",
    async fill(ctx) {
      await declineCookies(ctx.cdp, { timeoutMs: 5000, ...cookies });
      await clickLink(ctx.cdp, createLink);
      await ctx.cdp.waitFor(FORM, 30_000);
      return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: FORM, questions: QUESTIONS, maxSteps: 2 });
    },
  };
}
