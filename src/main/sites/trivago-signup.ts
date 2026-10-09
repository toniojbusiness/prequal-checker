import { handOffIfBlocked } from "../adapters/guards";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";
import { submitEmailStep } from "../adapters/kit/signupSteps";

/** Page-side: which step of auth.trivago.com's sign-in the run is on, or "" before it. */
const STEP = `(() => {
  if (location.hostname !== "auth.trivago.com") return "";
  if (/^\\/[a-z]{2}-[A-Z]{2}\\/register\\/?$/.test(location.pathname)) return "register";
  if (/^\\/[a-z]{2}-[A-Z]{2}\\/login\\/?$/.test(location.pathname)) return "sign-in";
  return document.querySelector("form #email") ? "email" : "";
})()`;

/**
 * The create-password box is marked autocomplete="current-password", as a sign-in's is, which
 * would leave it out of a sign-up's fields: it is marked as the new password it is.
 */
const MARK_NEW_PASSWORD = `document.querySelectorAll('form input#password[autocomplete="current-password"]').forEach(el => el.setAttribute("autocomplete", "new-password"))`;

/**
 * trivago's accounts live on auth.trivago.com, reached through the site's own sign-in so that
 * its OAuth state is set: the header's "Create account" opens a dialog with an email box and
 * "Continue with email", which goes to auth.trivago.com's authorize address with the email as
 * its hint. That service's first page ("Sign in or create account", an email box and
 * "Continue") looks the email up and goes on to /en-US/login for a known one, which ends the
 * run, or /en-US/register for a new one: "Create password" (at least 10 characters, an
 * uppercase letter among them) and "Continue", which creates the account, agreeing to the terms
 * by the click itself ("By creating an account, you agree to our Privacy policy and Terms of
 * use"). Only Korean accounts get a consent box there. The site then emails a link confirming
 * the address, which the account doesn't wait on. The modal cookie banner is Usercentrics'.
 * Akamai turns away curl and headless browsers, not the app's panel. The register page is
 * mapped from the service's scripts, not seen: reaching it means sending the email.
 */
export default {
  kind: "signup",
  id: "trivago-signup",
  name: "trivago",
  startUrl: "https://www.trivago.com/en-US",
  allowedDomains: ["trivago.com"],
  async fill(ctx) {
    const { cdp } = ctx;
    await declineCookies(cdp, { reject: /^essential cookies only$/i, timeoutMs: 15_000 });
    await clickButton(cdp, /^create account$/i, 30_000);
    await submitEmailStep(ctx, /^enter email address\b/, /^continue with email$/i);
    const deadline = Date.now() + 45_000;
    let step = "";
    for (let sent = false; step !== "register" && step !== "sign-in"; ) {
      step = await cdp.evaluate<string>(STEP);
      await handOffIfBlocked(ctx);
      // The service's own email page, if the hint didn't take it past that.
      if (step === "email" && !sent) {
        await submitEmailStep(ctx, /^sign in or create account\b/, /^continue$/i);
        sent = true;
      }
      if (Date.now() > deadline) {
        await ctx.handOff("trivago didn't move on from its email step. Go on to its create-password page in the panel, then click Continue in the sidebar.");
        step = await cdp.evaluate<string>(STEP);
        break;
      }
      await cdp.sleep(500);
    }
    if (step === "sign-in") {
      ctx.log("The site already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^continue$/i,
      signUp: true,
      maxSteps: 2,
      beforePage: async ({ cdp }) => {
        await cdp.evaluate(MARK_NEW_PASSWORD);
      },
    });
  },
} satisfies SignupAdapter;
