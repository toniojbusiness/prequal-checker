import { leave, type SiteQuestion } from "../adapters/questions";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Hairenik (the Hairenik Association's store, publisher of the Armenian Weekly and Hairenik), on
 * WooCommerce: its account page shows Login and Register tabs; the Register tab's form takes the email and a password. Beside them sits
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
    // The Login tab shows first, its form the only one in view.
    await ctx.cdp.waitFor("form.login", 30_000);
    // The tab, the only Register button shown until its form is.
    await clickButton(ctx.cdp, /^register$/i);
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2, questions: QUESTIONS });
  },
} satisfies SignupAdapter;
