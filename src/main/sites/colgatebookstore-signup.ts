import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Colgate Bookstore (Colgate University's campus store: apparel, gifts and books), on the same ASP
 * store as the University of Alabama Supply Store: account_create.asp asks the email twice and the
 * password twice, an email-communications box (left unticked), a shipping address (first and last
 * name, address, country, city, state, ZIP and a daytime phone; the second line left empty) and a
 * "Same as shipping address" box with a billing block; "Create My Account" creates the account.
 */
export default {
  kind: "signup",
  id: "colgatebookstore-signup",
  name: "Colgate Bookstore",
  startUrl: "https://www.colgatebookstore.com/account_create.asp",
  allowedDomains: ["colgatebookstore.com"],
  category: "retail-general",
  async fill(ctx) {
    const form = "form#account-create";
    await ctx.cdp.waitFor(`${form} #fPasswordConfirm`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
