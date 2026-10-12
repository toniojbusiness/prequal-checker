import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Princess's "Create an account" is one page (login details, profile with title and birthday,
 * address, phones, whether you have cruised before, offers by email), ending in CREATE ACCOUNT.
 * The site then emails a link to verify the address, which Gmail opens in the panel (see
 * SignupAdapter.emailed).
 */
export default {
  kind: "signup",
  id: "princess-signup",
  name: "Princess Cruises",
  // /my-princess/register/ redirects here.
  startUrl: "https://www.princess.com/my-princess/create-account/",
  allowedDomains: ["princess.com"],
  // "We've emailed you a verification link", from princess.com, once CREATE ACCOUNT is clicked.
  emailed: { from: ["princess.com"], link: "princess.com" },
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="contactEmail"]', 30_000);
    // One page, so there is never a button to advance with.
    // "This email is not available. Please provide another email for your account.", under the
    // email box once CREATE ACCOUNT is clicked, for an email that has an account.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, existingAccount: /\bthis email is not available\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
