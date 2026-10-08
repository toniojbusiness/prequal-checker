import { clickButton, fillSteps } from "../stepFiller";
import type { SignupAdapter } from "../types";

/**
 * A free STATUS rewards account. "Join Now" on the STATUS page opens Finish Line's
 * account.finishline.com form (name, birth date, email, phone, password), ending in "Create
 * Account", whose click enrolls in STATUS and agrees to its terms. The register page can't be
 * opened directly: it sends a fresh visitor home.
 */
export const finishLine: SignupAdapter = {
  kind: "signup",
  id: "finish-line-signup",
  name: "Finish Line",
  startUrl: "https://www.finishline.com/status",
  allowedDomains: ["finishline.com"],
  async fill(ctx) {
    await clickButton(ctx.cdp, /^join now$/i);
    // The form takes a moment to arrive; until then the page looks settled with nothing on it.
    await ctx.cdp.waitUntil(`location.hostname === "account.finishline.com" && !!document.querySelector('input[name="firstName"]')`, 30_000, "the create-account form");
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
};
