import { AccountLimit } from "../../adapters/kit/accountLimit";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/**
 * CampusHub turns every store's "Create My Account" down for hours at a time, from one computer
 * (codeQuota.ts KNOWN_LIMITS.campushub), saying nothing that tells it from one store's own
 * refusal: two in a row are its. An older app's runs leave its stores 2 hours then
 * (kit/accountLimit.ts).
 */
const LIMIT = new AccountLimit("CampusHub", { refusals: 2, restMs: 2 * 60 * 60_000 });

/**
 * A college or university's own store on PrismRBS's CampusHub storefront (University of Alabama
 * Supply Store, Colgate Bookstore), each on the school's domain with its own accounts, open to
 * anyone: account_create.asp asks the email twice and the password twice, an email-communications
 * box (and on some a buyback-mail box, both left unticked), a shipping address (first and last
 * name, address, country, city, state, ZIP and a daytime phone; the second line left empty) and a
 * "Same as shipping address" box with a billing block; "Create My Account" creates the account.
 * A YOLO run sets the stores aside while CampusHub turns new accounts down (LIMIT).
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
      LIMIT.before(ctx);
      const form = "form#account-create";
      await ctx.cdp.waitFor(`${form} #fPasswordConfirm`, 30_000);
      // One page, so there is never a button to advance with.
      const outcome = await fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, form, maxSteps: 2, createRefused: (said) => LIMIT.refused(ctx, said) });
      if (outcome === "submitted") LIMIT.made();
      return outcome;
    },
  };
}
