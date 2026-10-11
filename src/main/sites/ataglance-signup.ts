import { check, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The required box reads "I have read and understand the Privacy Notice.", which agrees as a terms box does. */
const QUESTIONS: SiteQuestion[] = [{ id: "termsAgreement", ask: [/^i have read and understand the privacy notice\b/], controls: ["checkbox"], answer: () => check() }];

/**
 * AT-A-GLANCE, on its own storefront. Its account-registration page is one form: email, the
 * password twice and a required box ("I have read and understand the Privacy Notice"), which is
 * ticked (see QUESTIONS). "Submit" creates the account; the site then emails a link confirming the
 * address, which Gmail opens.
 */
export default {
  kind: "signup",
  id: "ataglance-signup",
  name: "AT-A-GLANCE",
  startUrl: "https://www.ataglance.com/account-registration/",
  allowedDomains: ["ataglance.com"],
  emailed: { from: ["ataglance.com"], link: "ataglance.com" },
  async fill(ctx) {
    const form = "form#Create-form";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
