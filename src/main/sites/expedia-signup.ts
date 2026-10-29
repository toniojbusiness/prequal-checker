import { DEEP } from "../cdp";
import { handOffIfBlocked } from "../adapters/guards";
import { fillSteps } from "../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../adapters/types";
import { submitEmailStep } from "../adapters/kit/signupSteps";

/** The site's own wording for an email it knows, on its sign-up page. */
const EXISTING_ACCOUNT = /\bthis email address is already associated with an account\b/i;

/**
 * Page-side: where the email step led, once it has. The code page serves sign-in and sign-up
 * alike; only an account with a password gets its "use a password instead" button
 * (#passwordButton) there.
 */
const AFTER_EMAIL = `(() => {
  ${DEEP}
  const shown = sel => deepAll(sel).some(el => el.getClientRects().length > 0);
  if (${EXISTING_ACCOUNT}.test(document.body?.innerText ?? "") || shown("#passwordButton")) return "sign-in";
  if (shown("#legalConsentSubmitButton")) return "terms";
  if (shown("#verify-sms-one-time-passcode-input")) return "code";
  return "";
})()`;

/** The exact text of the button `selector` finds, as an anchored pattern, or null if none shows. */
async function buttonText(ctx: AdapterContext, selector: string): Promise<RegExp | null> {
  const label = await ctx.cdp.evaluate<string>(`(() => { ${DEEP} const b = deepAll(${JSON.stringify(selector)}).find(el => el.getClientRects().length > 0); return b ? b.innerText.trim().replace(/\\s+/g, " ") : ""; })()`);
  return label ? new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") : null;
}

/**
 * Expedia, Hotels.com and Vrbo share one Expedia Group account (One Key): each site's sign-in
 * says "Unlock a world of rewards with one account across Expedia, Hotels.com, and Vrbo", and
 * hotels.com/user/create-account and expedia.com/signup open the same "Sign in or create an
 * account" page (vrbo.com/login too). It is email first and passwordless: after Continue the
 * site emails a 6-digit code ("Let's confirm it's you"), for a new email and a known one alike,
 * so even a test run emails a code. The code box goes to the user, or Gmail types it from
 * the email (see SignupAdapter.emailed). A known email with a
 * password also gets a button for signing in with it, and the sign-up page answers some known
 * emails with "This email address is already associated with an account": both end the run.
 * The code page's button (the site's scripts log it as "sign_up.submitted") creates the account;
 * its text comes from the server, so it is read from the page. A marketing box there, if the
 * site shows one, is left as it is. Arkose Labs can challenge the email step or the code (the
 * scripts load it on both); that goes to the user too. After the account exists the site asks
 * "What name do you use on your travel ID?" (first and last name, "Receive deals, offers, and
 * other information", left as it is) and "Create a password" ("Set a password to use in
 * addition to other secure sign in methods"); a real run fills each from the profile and the
 * saved password and moves on with its button. Those pages and the code page are mapped from
 * the site's scripts (element ids, button roles), not seen: sending the email starts the code.
 * Social sign-in buttons are never clicked.
 */
export default {
  kind: "signup",
  id: "expedia-signup",
  name: "Expedia, Hotels.com and Vrbo",
  startUrl: "https://www.expedia.com/signup",
  allowedDomains: ["expedia.com", "travel-assets.com"],
  testRunSideEffect: "emails a 6-digit code to your email",
  emailed: { from: ["expedia.com"] },
  async fill(ctx) {
    const { cdp } = ctx;
    await submitEmailStep(ctx, /loginformemailinput/, /^continue$/i);
    // The lookup and the code page load asynchronously.
    const deadline = Date.now() + 45_000;
    for (;;) {
      await handOffIfBlocked(ctx);
      const next = await cdp.evaluate<string>(AFTER_EMAIL);
      if (next === "code") break;
      if (next === "sign-in") {
        ctx.log("The site already has an account for this email, so there is nothing to create");
        return "existing-account";
      }
      // A terms pop-up some markets get: agreeing to the terms is what creating the account means.
      if (next === "terms") await cdp.click("#legalConsentSubmitButton");
      if (Date.now() > deadline) throw new Error("Expedia didn't move on from its email step");
      await cdp.sleep(500);
    }
    const create = await buttonText(ctx, "#verifyOtpFormSubmitButton");
    if (!create) throw new Error("Expedia's code page has no button");
    const outcome = await fillSteps(ctx, { next: /(?!)/, submit: create, signUp: true, maxSteps: 2, existingAccount: EXISTING_ACCOUNT });
    if (outcome !== "submitted") return outcome;
    // The account exists now; the name and password pages complete it, in whichever order.
    for (let step = 0; step < 2; step++) {
      const until = Date.now() + 20_000;
      let page: RegExp | null = null;
      while (!page && Date.now() < until) {
        page = (await buttonText(ctx, "#accountInfoFormSubmitButton")) ?? (await buttonText(ctx, "#upsertPasswordSubmitButton"));
        if (!page) await cdp.sleep(500);
      }
      if (!page) break;
      await fillSteps(ctx, { next: /(?!)/, submit: page, signUp: true, maxSteps: 2 });
    }
    return "submitted";
  },
} satisfies SignupAdapter;
