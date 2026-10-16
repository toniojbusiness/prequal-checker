import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its one "Name" box: the profile's full name. */
const QUESTIONS: SiteQuestion[] = [{ id: "fullName", ask: [/^(your )?name\b/i], controls: ["text"], answer: (p) => text(`${p.firstName} ${p.lastName}`) }];

/**
 * Discover Bisbee (the Bisbee, Arizona visitor shop: tours, gifts and local goods), on
 * WooCommerce. Its account page holds the log-in form and, beside it, "Register": the name, the
 * email, a phone (no code is texted) and one password; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "discover-bisbee-signup",
  name: "Discover Bisbee",
  startUrl: "https://www.discoverbisbee.com/my-account/",
  allowedDomains: ["discoverbisbee.com"],
  category: "travel",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
