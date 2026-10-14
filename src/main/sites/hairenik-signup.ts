import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Hairenik (the Hairenik Association's store, publisher of the Armenian Weekly and Hairenik), on
 * WooCommerce: its account page's Register form takes the email and a password. Beside them sits
 * an off-screen "Anti-spam" box (name email_2) that a person never fills, left empty. "Register"
 * creates the account.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "antiSpam", ask: [/anti-?spam/], controls: ["text"], answer: () => leave() }];

export default {
  kind: "signup",
  id: "hairenik-signup",
  name: "Hairenik",
  startUrl: "https://hairenik.com/my-account/",
  allowedDomains: ["hairenik.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form.register";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2, questions: QUESTIONS });
  },
} satisfies SignupAdapter;
