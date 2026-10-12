import { clickLink } from "../adapters/kit/links";
import { handOffIfBlocked, type SiteBlocker } from "../adapters/guards";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The code step's box (Auth0's, named "code"), for Gmail to type the code into. */
const CODE: SiteBlocker[] = [{ selector: 'input[name="code"]', what: "the code Levi's emailed you", emailed: true }];

/**
 * A Levi's account is a free Red Tab membership, on Levi's Auth0 sign-in (auth.levi.com). The
 * login page's "Join Now" link opens the sign-up: an email page, whose "Continue" emails a
 * 6-digit code (/u/email-identifier/challenge), then the step that sets up the account. Every
 * one of these buttons says "Continue", so the email step is done here and only the step after
 * the code goes to fillSteps, where "Continue" is the create button. Continuing agrees to the
 * terms by the click itself; the "New subscribers get 15% off" email box is left as it is.
 * Gmail types the code from the email and clicks the step's Continue (see SignupAdapter.emailed),
 * or the code goes to the user.
 */
export default {
  kind: "signup",
  id: "levis-signup",
  name: "Levi's",
  startUrl: "https://www.levi.com/US/en_US/login",
  allowedDomains: ["levi.com"],
  testRunSideEffect: "emails you a verification code",
  emailed: { from: ["levi.com"], confirm: /^continue$/i },
  async fill(ctx) {
    const { cdp } = ctx;
    // A browser signed in to Levi's is sent from the login page to the shop (its welcome-bonus
    // page): the account was made before.
    await cdp.waitUntil(`!!document.querySelector('a[href*="/u/signup"]') || (location.host === "www.levi.com" && /\\/(welcome-bonus|account)\\b/.test(location.pathname))`, 30_000, "Levi's login page");
    if (!(await cdp.evaluate<boolean>(`!!document.querySelector('a[href*="/u/signup"]')`))) {
      ctx.log("Levi's opened its shop, signed in, so there is nothing to create");
      return "existing-account";
    }
    // The link carries the sign-in's state; following it is what a click on it does.
    await cdp.goto(await cdp.evaluate<string>(`document.querySelector('a[href*="/u/signup"]').href`));
    await cdp.waitFor('input[name="email"]', 30_000);
    await cdp.fill('input[name="email"]', ctx.profile.email);
    await clickButton(cdp, /^continue$/i);
    await cdp.sleep(1500);
    await handOffIfBlocked(ctx);
    const leftEmailStep = `!location.pathname.startsWith("/u/signup/identifier")`;
    try {
      await cdp.waitUntil(leftEmailStep, 20_000, "the step after the email");
    } catch {
      await ctx.handOff("Levi's didn't move on from its email step. Fix anything it highlighted and click Continue in the panel, then click Continue here.");
      await cdp.waitUntil(leftEmailStep, 5_000, "the step after the email");
    }
    // The code Levi's emailed: typed from Gmail, else the user's to enter.
    const onCodeStep = `location.pathname.startsWith("/u/email-identifier")`;
    while (await cdp.evaluate<boolean>(onCodeStep)) {
      if (!(await handOffIfBlocked(ctx, CODE))) {
        await ctx.handOff("Levi's emailed you a verification code. Enter it in the panel and click its Continue, then click Continue here.");
      }
      await cdp.waitUntil(`!(${onCodeStep})`, 10_000).catch(() => undefined);
    }
    // Auth0's passkey offer, seen in a real run after the code (/u/signup/passkeys): declined, as
    // the account signs in with its password.
    if (await cdp.evaluate<boolean>(`location.pathname.startsWith("/u/signup/passkeys")`)) {
      const skip = /^(continue without( a)? passkeys?|remind me later|not now|skip( for now)?|maybe later|no,? thanks)$/i;
      try {
        await clickButton(cdp, skip, 5000);
      } catch {
        await clickLink(cdp, skip, 5000);
      }
      ctx.log("Declined Levi's offer to set up a passkey");
      await cdp.waitUntil(`!location.pathname.startsWith("/u/signup/passkeys")`, 15_000, "the step after the passkey offer");
      // The new account, signed in, back on the shop, as seen in a real run: there is nothing left.
      await cdp.sleep(3000);
      if (await cdp.evaluate<boolean>(`location.host === "www.levi.com"`)) {
        ctx.log("Levi's opened its shop, signed in to the new account");
        return "submitted";
      }
    }
    // A known email ends up on Auth0's sign-in pages instead, which are never filled.
    if (await cdp.evaluate<boolean>(`location.pathname.startsWith("/u/login")`)) {
      ctx.log("Levi's already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
