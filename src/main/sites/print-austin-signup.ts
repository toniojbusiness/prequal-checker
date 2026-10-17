import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its hidden "name" box (wp2print's `name-fld`, hidden by script), a trap for bots: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "honeypot", ask: [/^name$/i, /\bname-fld\b/i], controls: ["text"], answer: () => leave() }];

/**
 * Print Austin (a print shop for cards, invitations and signs, Austin, Texas), on WooCommerce. Its
 * account page holds the log-in form and, beside it, "Register": email and one password;
 * "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "print-austin-signup",
  name: "Print Austin",
  startUrl: "https://printaustin.com/index.php/my-account/",
  allowedDomains: ["printaustin.com"],
  category: "retail-print",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
