import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * craigslist, on its own site: its log-in page has "Create an account" with one email box beside
 * the log-in form, which is never filled. "Create account" sends a link that confirms the account
 * and sets the password, which Gmail opens.
 */
export default {
  kind: "signup",
  id: "craigslist-signup",
  name: "craigslist",
  startUrl: "https://accounts.craigslist.org/login",
  allowedDomains: ["craigslist.org"],
  category: "retail-general",
  emailed: { from: ["craigslist.org"], link: "craigslist.org" },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: "form:has(button[type=submit]):not(:has(input[type=password]))", maxSteps: 2 });
  },
} satisfies SignupAdapter;
