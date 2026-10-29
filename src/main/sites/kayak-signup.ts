import { DEEP } from "../cdp";
import { handOffIfBlocked } from "../adapters/guards";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickButtonIfShown } from "../adapters/kit/popups";

/** Page-side: where the email step led, once its lookup has answered. */
const AFTER_EMAIL = `(() => {
  ${DEEP}
  const shown = sel => deepAll(sel).some(el => el.getClientRects().length > 0);
  if (/\\blet['’]s get you set up\\b/i.test(document.body?.innerText ?? "")) return "register";
  if (shown("#code-input-0") || shown('input[type="password"]')) return "sign-in";
  return "";
})()`;

/** Page-side: whether the code page's first box shows. */
const CODE_SHOWN = `(() => { ${DEEP} return deepAll("#code-input-0").some(el => el.getClientRects().length > 0); })()`;

/**
 * KAYAK's /login, "Sign in or create an account", is passwordless and shared by sign-in and
 * sign-up; Booking.com, its owner's other brand, keeps accounts of its own. "Continue with
 * email" opens the email form ("Enter email"), whose submit button says "Sign in", like the
 * header's button beside it. The site's scripts look the email up (a NO_SUCH_USER answer for a
 * new one) and then show, for a new email, "Let's get you set up. We'll create an account for
 * <email>", with an "Email me KAYAK's favorite deals" box (which the page ticks, and which is
 * unticked) and "Create your account", which agrees to the terms ("By signing up, you accept
 * our Terms of Use and Privacy Policy") by the click itself. That click (email/startRegister)
 * emails a 6-digit code; the code page ("Please verify your email address", six boxes that
 * send themselves once full) goes to the user, or Gmail types it from the email (see
 * SignupAdapter.emailed), and its answer creates the account. A known email gets that code
 * page straight from the email step, which emails a sign-in code, or a password box: both end
 * the run. A test run sends nothing for a new email. A privacy notice ("I understand") can
 * cover the buttons; it is closed first. The register and code pages are mapped from the
 * site's scripts, not seen: reaching them means sending the email.
 */
export default {
  kind: "signup",
  id: "kayak-signup",
  name: "KAYAK",
  startUrl: "https://www.kayak.com/login",
  allowedDomains: ["kayak.com", "r9cdn.net"],
  emailed: { from: ["kayak.com"] },
  async fill(ctx) {
    const { cdp } = ctx;
    await clickButtonIfShown(cdp, /^i understand$/i);
    await clickButton(cdp, /^continue with email$/i, 30_000);
    await cdp.waitFor("#auth-email-input", 15_000);
    await cdp.fill("#auth-email-input", ctx.profile.email, { keyByKey: true });
    // The form's own submit, not the header's "Sign in" beside it.
    await cdp.click('form:has(#auth-email-input) button[type="submit"]');
    const deadline = Date.now() + 30_000;
    let next = "";
    while (!(next = await cdp.evaluate<string>(AFTER_EMAIL))) {
      await handOffIfBlocked(ctx);
      if (Date.now() > deadline) {
        await ctx.handOff("KAYAK didn't move on from its email step. Go on to its create-account step in the panel, then click Continue in the sidebar.");
        next = await cdp.evaluate<string>(AFTER_EMAIL);
        break;
      }
      await cdp.sleep(500);
    }
    if (next === "sign-in") {
      ctx.log("The site already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    const outcome = await fillSteps(ctx, { next: /(?!)/, submit: /^create your account$/i, signUp: true, maxSteps: 2 });
    if (outcome !== "submitted") return outcome;
    // The code it emails now finishes the account; the global code check hands it over, again
    // after a wrong one, which empties the boxes.
    await cdp.waitUntil(CODE_SHOWN, 20_000, "KAYAK's code page").catch(() => undefined);
    let until = Date.now() + 30_000;
    while ((await cdp.evaluate<boolean>(CODE_SHOWN)) && Date.now() < until) {
      if (await handOffIfBlocked(ctx)) until = Date.now() + 30_000;
      else await cdp.sleep(500);
    }
    return "submitted";
  },
} satisfies SignupAdapter;
