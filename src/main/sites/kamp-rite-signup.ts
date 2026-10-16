import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its hidden "wc_website_input" box, a trap for bots: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "honeypot", ask: [/\bwc_website_input\b/i, /^website$/i], controls: ["text"], answer: () => leave() }];

/**
 * Kamp-Rite (tent cots and camping gear, Sacramento), on WooCommerce. Its account page holds the log-in form and, beside it,
 * "Register": email and one password, beside a newsletter box (unticked) and a hidden box for bots, left empty; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "kamp-rite-signup",
  name: "Kamp-Rite",
  startUrl: "https://kamprite.com/my-account/",
  allowedDomains: ["kamprite.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
