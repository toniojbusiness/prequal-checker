import { declineCookies } from "../adapters/kit/cookieBanner";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Snow King Mountain's webstore, on accesso: its log-in page has a Register form (the email and the
 * password twice) beside the log-in form, which is never filled. "Register" creates the free
 * webstore account.
 */
export default {
  kind: "signup",
  id: "snowking-signup",
  name: "Snow King Mountain",
  startUrl: "https://store.snowkingmountain.com/en/accounts/login/",
  allowedDomains: ["snowkingmountain.com"],
  category: "travel",
  platform: "accesso",
  async fill(ctx) {
    await declineCookies(ctx.cdp);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
