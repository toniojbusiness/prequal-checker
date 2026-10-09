import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/**
 * Bath & Body Works' "Create a Rewards Account" page is one form (email, name, ZIP, phone, an
 * optional birthday) with no password. Its account is the free Rewards membership: the
 * "Join My Bath & Body Works Rewards." box agrees to the program's terms, and the site won't
 * send the form without it ("Please select the checkbox to proceed"). "Send verification email"
 * creates the account, which the user then confirms from the email. The text offers box is
 * left as it is; the cookie banner covers the bottom of the form until it is answered.
 * Once it is sent, Gmail opens the emailed link in the panel (see SignupAdapter.emailed).
 */
export default {
  kind: "signup",
  id: "bath-and-body-works-signup",
  name: "Bath & Body Works",
  startUrl: "https://www.bathandbodyworks.com/registration",
  allowedDomains: ["bathandbodyworks.com"],
  emailed: { from: ["bathandbodyworks.com"], link: "bathandbodyworks.com" },
  async fill(ctx) {
    await declineCookies(ctx.cdp, { oneTrust: true });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^send verification email$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
