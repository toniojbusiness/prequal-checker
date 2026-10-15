import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Flite Test (RC planes and drones: videos, articles, forum and store), on its own site:
 * /me/register asks a username, the email twice and the password twice, with "Sign me up for the
 * Flite Test newsletter", which the site ticks, unticked; "Register" creates the account ("You've been registered!"), finished by the link it
 * emails, opened from Gmail.
 */
export default {
  kind: "signup",
  id: "flitetest-signup",
  name: "Flite Test",
  startUrl: "https://www.flitetest.com/me/register",
  allowedDomains: ["flitetest.com"],
  category: "retail-hobbies",
  emailed: { from: ["flitetest.com"], link: "flitetest.com" },
  async fill(ctx) {
    const form = "form#userRegister";
    await ctx.cdp.waitFor(`${form} #confirmPassword`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /register/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
