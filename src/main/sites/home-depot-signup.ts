import { DEEP } from "../cdp";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { submitEmailStep } from "../adapters/kit/signupSteps";

/** Page-side: where the email step led, once it has: the create-account form or a sign-in. */
const AFTER_EMAIL = `(() => {
  ${DEEP}
  const shown = sel => deepAll(sel).some(el => el.getClientRects().length > 0);
  const personal = deepAll("button").some(b => b.getClientRects().length > 0 && /^myself \\(personal account\\)$/i.test(b.innerText.trim().replace(/\\s+/g, " ")));
  if (personal || shown("#phoneNumber")) return "create";
  if (shown('input[type="password"]')) return "sign-in";
  return "";
})()`;

/**
 * The Home Depot's create-account address opens its email-first sign-in ("Enter Your Email
 * Address", Continue). A new email gets a three-step form on one page: "I'm shopping for" with
 * the "Myself (Personal Account)" tile already chosen (the other, "My Business (Pro Xtra
 * Account)", is never clicked), "My phone number will be" (for recovering the account), then
 * "I want to sign in using" with "One Time Passcode (Suggested)" or "A Password". The run picks
 * "A Password", since the account is made with the saved password, and stops on "Create My
 * Account". "Keep me signed in" comes ticked and is left as it is. A known email gets a password
 * box for signing in instead. The tiles stay on screen once chosen, so they can't be fillSteps'
 * `next` (it would click them again on every pass): the run clicks each once itself.
 * The site's bot checks often refuse the email step ("We're sorry. There was a temporary
 * technical issue. Please try again later."); the run then stops with that showing.
 */
export default {
  kind: "signup",
  id: "home-depot-signup",
  name: "The Home Depot",
  startUrl: "https://www.homedepot.com/auth/view/createaccount",
  allowedDomains: ["homedepot.com"],
  async fill(ctx) {
    const { cdp } = ctx;
    // The box has no label: only its name, "username", and autocomplete say what it is.
    await submitEmailStep(ctx, /\busername\b/, /^continue$/i);
    const deadline = Date.now() + 30_000;
    let next = "";
    while (!next && Date.now() < deadline) {
      await cdp.sleep(500);
      next = await cdp.evaluate<string>(AFTER_EMAIL);
    }
    if (next === "sign-in") {
      ctx.log("The site already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    if (!next) throw new Error("The Home Depot didn't move on from its email step");
    // Chosen already on arrival, but the phone step opens only once it is clicked.
    await clickButton(cdp, /^myself \(personal account\)$/i);
    await cdp.waitFor("#phoneNumber", 10_000);
    await cdp.fill("#phoneNumber", ctx.profile.phone, { keyByKey: true });
    // The sign-in choice opens once the phone number is in.
    await clickButton(cdp, /^a password$/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
