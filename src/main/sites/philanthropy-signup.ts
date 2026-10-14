import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its two optional WooCommerce Memberships profile questions are left empty. */
const QUESTIONS: SiteQuestion[] = [
  { id: "jobTitle", ask: [/what is your job title/, /\bjob-title\b/], controls: ["text"], answer: () => leave() },
  { id: "responsibility", ask: [/primary area of responsibility/, /\bprimary-responsibility\b/], controls: ["select"], answer: () => leave() },
];

/**
 * The Chronicle of Philanthropy (nonprofit-sector news), its free account on WooCommerce: /login/'s
 * Register form asks first and last name, the email and a password, with two optional profile
 * questions (left empty) and the "Philanthropy Today" newsletter box the site ticks (unticked);
 * "Register" creates the account. The Log in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "philanthropy-signup",
  name: "The Chronicle of Philanthropy",
  startUrl: "https://www.philanthropy.com/login/",
  allowedDomains: ["philanthropy.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2, questions: QUESTIONS });
  },
} satisfies SignupAdapter;
