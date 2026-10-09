import { handOffIfBlocked } from "../adapters/guards";
import { declineCookies } from "../adapters/kit/cookieBanner";
import { submitEmailStep } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Dyson's "Sign up and register" page (/registration, where the sign-in page's "Sign up" link
 * leads) starts with the email alone; its "Continue" looks the email up. Only that step has been
 * seen: the page's script sits behind Cloudflare, which blocks plain requests for it, so what
 * follows "Continue" is unknown. The run does the email step itself, waits for the page to move
 * on (a password box, a code box or another address), and then fills what it finds, stopping on
 * "Create account" if that is the next page's button. A code Dyson may email goes to the user.
 * The OneTrust cookie banner covers the page until it is answered, and is declined. Seen in a
 * real run: once the email is typed the page checks it and shows the rest of the form under it
 * (first and last name, password twice) with no "Continue", ending in "Save".
 */
export default {
  kind: "signup",
  id: "dyson-signup",
  name: "Dyson",
  startUrl: "https://www.dyson.com/registration",
  allowedDomains: ["dyson.com"],
  async fill(ctx) {
    const { cdp } = ctx;
    await declineCookies(cdp, { oneTrust: true, timeoutMs: 15_000 });
    const movedOn = `!!document.querySelector('input[type="password"], input[autocomplete="one-time-code"]') || location.pathname !== "/registration"`;
    try {
      await submitEmailStep(ctx, /\bemail\b/, /^continue$/i);
    } catch (err) {
      // The page can check the email as it is typed and show the rest of the form under it, with
      // no "Continue" (seen in a real run).
      if (!(await cdp.evaluate<boolean>(movedOn))) throw err;
    }
    try {
      await cdp.waitUntil(movedOn, 20_000, "the step after the email");
    } catch {
      await handOffIfBlocked(ctx);
      if (!(await cdp.evaluate<boolean>(movedOn))) {
        await ctx.handOff("Dyson didn't move on from its email step. Fix anything it highlighted and click Continue in the panel, then click Continue here.");
      }
    }
    return fillSteps(ctx, { next: /(?!)/, submit: /^(create account|sign up|register|save)$/i, signUp: true, maxSteps: 3 });
  },
} satisfies SignupAdapter;
