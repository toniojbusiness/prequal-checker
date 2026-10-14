import { choice, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * "What best describes you?" (Educator, Home School Instructor, Principal, Administrator, IT
 * Professional, Librarian, Parent) is answered Parent; the off-screen "Anti-spam" box (name
 * email_2) that a person never fills is left empty.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "userType", ask: [/\buser_type\b/, /what best describes you/], controls: ["select"], answer: () => choice(/^parent$/i) },
  { id: "antiSpam", ask: [/anti-?spam/], controls: ["text"], answer: () => leave() },
];

/**
 * Kids Discover (a children's science and history magazine), on WooCommerce: its My Account
 * page's Register form asks the email, first and last name, the password twice and what describes
 * you; "Please send me Free Resources, Special Deals and Promotions", ticked by the site, is
 * unticked. "Register" creates the account.
 */
export default {
  kind: "signup",
  id: "kidsdiscover-signup",
  name: "Kids Discover",
  startUrl: "https://kidsdiscover.com/my-account/",
  allowedDomains: ["kidsdiscover.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form#kd-reg-form";
    await ctx.cdp.waitFor(`${form} #reg_password2`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2, questions: QUESTIONS });
  },
} satisfies SignupAdapter;
