import { declineCookies } from "../../adapters/kit/cookieBanner";
import { withPasswordRule } from "../../adapters/kit/password";
import { leave, type SiteQuestion } from "../../adapters/questions";
import { clickButton, fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/** Its hidden "sefrmname" box, a trap for bots: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "honeypot", ask: [/\bsefrmname\b/], controls: ["text"], answer: () => leave() }];

/**
 * Independent bike shops on Workstand (formerly SmartEtailing), each on its own domain with its own
 * accounts: account.cfm?action=createAccount's "New Customer" form asks the email, first and last
 * name and a password twice, beside a "Please inform me about specials and events!" box (left
 * unticked); "Create An Account" creates the account. The sign-in and order-lookup forms beside it
 * are never sent.
 */
export function workstandSignup(id: string, name: string, domain: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/account.cfm?action=createAccount`,
    allowedDomains: [domain],
    category: "retail-sports",
    async fill(ctx) {
      const form = "form#seNewCustomer";
      await ctx.cdp.waitFor(`${form} #newConfirmPassword`, 30_000);
      // One page, so there is never a button to advance with.
      return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
    },
  };
}

/**
 * A shop that moved to Workstand's newer storefront (Colonial Bicycle Company and Steelhead Cycles,
 * by December 2026), where account.cfm answers "not found". Its /login page opens on "Sign in";
 * "New here? Create an account" swaps that form for the create one: first and last name, the
 * email, one password ("At least 8 characters.") and an "Email me news and offers" box (unticked
 * if the shop ticks it); "Create account" makes the account. Its cookie notice is declined. The
 * newsletter box in the footer is never filled.
 */
export function workstandStorefrontSignup(id: string, name: string, domain: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/login`,
    allowedDomains: [domain],
    category: "retail-sports",
    async fill(ctx) {
      // The sign-in form's password box is a saved one's; only the create form's is a new one's.
      const form = 'form:has(input#password[autocomplete="new-password"])';
      await declineCookies(ctx.cdp, { reject: /^decline$/i, timeoutMs: 3000 });
      await clickButton(ctx.cdp, /^new here\? create an account$/i, 30_000);
      await ctx.cdp.waitFor(`${form} input#firstName`, 15_000);
      const run = withPasswordRule(ctx, (pw) => pw.length >= 8, `${name} takes only passwords of 8 or more characters`);
      // One page, so there is never a button to advance with.
      return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
    },
  };
}
