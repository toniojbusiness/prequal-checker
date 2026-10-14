import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * DreamList (wish lists and gift registries, DoerHub, Inc.), on its own Drupal site: the home
 * page's join form asks first and last name, the email and a password (its terms box is hidden and
 * ticked by the site: "By creating an account, you confirm you are over 13 years of age and agree
 * to DreamList's Privacy Policy & Terms"); "Sign Up" creates the account, and a validation link
 * it may email is opened from Gmail.
 */
export default {
  kind: "signup",
  id: "dreamlist-signup",
  name: "DreamList",
  startUrl: "https://www.dreamlist.com/",
  allowedDomains: ["dreamlist.com"],
  category: "services",
  emailed: { from: ["dreamlist.com"], link: "dreamlist.com" },
  async fill(ctx) {
    const form = "form#joinForm1";
    await ctx.cdp.waitFor(`${form} input[name="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
