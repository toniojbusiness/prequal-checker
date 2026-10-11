import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** "What type of account is this?": Personal, which the site picks itself (its radios have no labels of their own), or Organization. */
const QUESTIONS: SiteQuestion[] = [{ id: "accountType", ask: [/\baccounttype\b/], controls: ["radio"], answer: () => leave() }];

/**
 * Cokesbury, on its own nopCommerce storefront. Its register page is one form: the account type
 * (see QUESTIONS), first and last name, an optional organization, email, an optional phone, a
 * username, the password twice and newsletter boxes (unticked if the site ticks them). "Create an
 * account" creates the account. A hidden honeypot box is never shown, so never typed into, and its
 * reCAPTCHA v3 scores only.
 */
export default {
  kind: "signup",
  id: "cokesbury-signup",
  name: "Cokesbury",
  startUrl: "https://www.cokesbury.com/register?returnUrl=/",
  allowedDomains: ["cokesbury.com"],
  async fill(ctx) {
    const form = "form.largeFormWrapper";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
