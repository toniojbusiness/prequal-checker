import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Yolo Journal (travel magazine and shop), on WooCommerce: its account page's register form takes a username and the email, with an opt-in box left unticked; "Register" creates the account and emails a link to set its password, opened from Gmail. */
export default {
  kind: "signup",
  id: "yolojournal-signup",
  name: "Yolo Journal",
  startUrl: "https://www.yolojournal.com/my-account/",
  allowedDomains: ["yolojournal.com"],
  emailed: { from: ["yolojournal.com"], link: "yolojournal.com" },
  category: "retail-print",
  async fill(ctx) {
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
