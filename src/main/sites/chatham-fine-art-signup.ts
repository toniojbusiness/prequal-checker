import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Chatham Fine Art (a fine art gallery, Chatham, Massachusetts; online sales), on Joomla: its
 * register page asks the name, a username (the profile's), the email twice and the password twice
 * (its first password box labelled for the filler); "Register" makes the account, which waits for
 * the activation link it emails.
 */
export default {
  kind: "signup",
  id: "chatham-fine-art-signup",
  name: "Chatham Fine Art",
  startUrl: "https://www.chathamart.com/register",
  allowedDomains: ["chathamart.com"],
  category: "retail-home",
  asks: ["emailed-link"],
  async fill(ctx) {
    const form = 'form[action*="/register/user/register"]';
    await ctx.cdp.waitFor(`${form} input#register_password2`, 30_000);
    // Its first password box has no label of its own.
    await ctx.cdp.evaluate(`document.querySelector("#register_password")?.setAttribute("aria-label", "Password")`);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
