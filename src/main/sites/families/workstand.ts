import { leave, type SiteQuestion } from "../../adapters/questions";
import { fillSteps } from "../../adapters/stepFiller";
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
