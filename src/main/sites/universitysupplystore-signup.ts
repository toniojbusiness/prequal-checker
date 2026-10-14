import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The University of Alabama Supply Store (the university's campus store: apparel, gifts and
 * supplies), on its own ASP site: account_create.asp asks the email twice and the password twice,
 * an email-communications switch (left off), a shipping address (first and last name, address,
 * country, city, state, ZIP and a daytime phone; the second line left empty) and a "Same as shipping
 * address" switch with a billing block; "Create My Account" creates the account.
 */
export default {
  kind: "signup",
  id: "universitysupplystore-signup",
  name: "University of Alabama Supply Store",
  startUrl: "https://www.universitysupplystore.com/account_create.asp",
  allowedDomains: ["universitysupplystore.com"],
  category: "retail-general",
  async fill(ctx) {
    const form = "form#account-create";
    await ctx.cdp.waitFor(`${form} #fPasswordConfirm`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
