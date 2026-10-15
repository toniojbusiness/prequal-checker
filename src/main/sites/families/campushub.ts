import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/**
 * A college or university's own store on PrismRBS's CampusHub storefront (University of Alabama
 * Supply Store, Colgate Bookstore), each on the school's domain with its own accounts, open to
 * anyone: account_create.asp asks the email twice and the password twice, an email-communications
 * box (and on some a buyback-mail box, both left unticked), a shipping address (first and last
 * name, address, country, city, state, ZIP and a daytime phone; the second line left empty) and a
 * "Same as shipping address" box with a billing block; "Create My Account" creates the account.
 */
export function campushubSignup(id: string, name: string, startUrl: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl,
    allowedDomains: [new URL(startUrl).hostname.split(".").slice(-2).join(".")],
    category: "retail-general",
    async fill(ctx) {
      const form = "form#account-create";
      await ctx.cdp.waitFor(`${form} #fPasswordConfirm`, 30_000);
      // One page, so there is never a button to advance with.
      return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, form, maxSteps: 2 });
    },
  };
}
