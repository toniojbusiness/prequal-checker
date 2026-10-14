import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Auction Ninja (estate sales and online auctions), its free bidder account: its register page
 * asks the name, email, password twice, ZIP and phone, with its alerts and tax-exempt boxes left
 * unticked; "Create Bidder Account" creates the account and sends the browser to its sign-in page
 * to verify it (`/signin?acc=verify`): the link it emails, from a sender not yet known.
 */
export default {
  kind: "signup",
  id: "auctionninja-signup",
  name: "Auction Ninja",
  startUrl: "https://www.auctionninja.com/register",
  allowedDomains: ["auctionninja.com"],
  category: "retail-general",
  asks: ["emailed-link"],
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create bidder account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
