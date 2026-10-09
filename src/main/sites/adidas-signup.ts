import { DEEP } from "../cdp";
import { handOffIfBlocked } from "../adapters/guards";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/**
 * Page-side: the screen adidas' account pop-up shows once its email step is done, by the
 * data-auto-id its scripts give each screen, or "" while it still shows none of them.
 */
const SCREEN = `(() => {
  ${DEEP}
  const ids = ["ACCOUNT_CREATED_SCREEN", "NEWACCOUNT_FIELDS_REQUIRED", "ACCOUNT_VERIFICATION_SCREEN", "PASSWORD_REQUIRED_SCREEN", "LOGIN_OPTIONS_SCREEN", "OTP_REQUIRED_SCREEN", "EXISTING_ACCOUNT_SCREEN"];
  return ids.find(id => deepAll('[data-auto-id="' + id + '"]').some(el => el.getClientRects().length > 0)) ?? "";
})()`;

/** Screens for an email adidas already knows: its sign-in, by password, code or passkey. */
const SIGN_IN = new Set(["PASSWORD_REQUIRED_SCREEN", "LOGIN_OPTIONS_SCREEN", "OTP_REQUIRED_SCREEN", "EXISTING_ACCOUNT_SCREEN"]);

/**
 * adidas' register page opens its account pop-up, "LOG IN OR SIGN UP", once its modal cookie
 * banner is answered ("REJECT NON-NECESSARY COOKIES"). The pop-up is email first, and its
 * CONTINUE creates the account: its fine print reads "By clicking the 'Continue' button, you are
 * joining adiClub, will receive emails with the latest news and updates, and agree to the TERMS
 * OF USE and ADICLUB TERMS AND CONDITIONS", and the site's scripts (account-portal-authn) send
 * those acceptances with the email. adiClub is free, but joining it signs the email up for
 * adidas' marketing emails, with no box to decline them. The run unticks only optional marketing
 * boxes, so this is unchanged. So a test run stops on CONTINUE, and the steps after it are mapped
 * from the scripts, not seen. For a new email the site answers with one of: a password to set for
 * the new account (ACCOUNT_CREATED_SCREEN, whose password box is marked "current-password", so it
 * is typed here), name and password fields (NEWACCOUNT_FIELDS_REQUIRED) or a code it emails
 * (ACCOUNT_VERIFICATION_SCREEN), the last two handed to the user; Gmail types the code from the
 * email first (see SignupAdapter.emailed). A known email gets its sign-in instead, which ends the
 * run. The earlier attempt's CONTINUE was answered with Akamai's challenge (a 428 and its
 * /ap/cca-custom.htm frame); a click that doesn't move on goes to the user. "Keep me logged in",
 * which the site ticks itself, is left as it is. The footer's "SIGN UP FOR FREE" and the social
 * sign-in buttons are never clicked.
 */
export default {
  kind: "signup",
  id: "adidas-signup",
  name: "adidas",
  startUrl: "https://www.adidas.com/us/account-register",
  allowedDomains: ["adidas.com"],
  emailed: { from: ["adidas.com"] },
  async fill(ctx) {
    const { cdp } = ctx;
    // The banner shows a few seconds after the page loads, and the pop-up only once it is answered.
    await declineCookies(cdp, { reject: /^reject non-necessary cookies$/i, timeoutMs: 20_000 });
    const form = 'form:has(input[name="username"])';
    await cdp.waitFor(form, 30_000);
    const outcome = await fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, form, maxSteps: 2 });
    if (outcome !== "submitted") return outcome;
    // The email lookup answers asynchronously.
    const deadline = Date.now() + 30_000;
    let screen = "";
    while (!(screen = await cdp.evaluate<string>(SCREEN)) && Date.now() < deadline) await cdp.sleep(500);
    if (SIGN_IN.has(screen)) {
      ctx.log("The site already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    if (screen === "ACCOUNT_CREATED_SCREEN" && ctx.profile.accountPassword) {
      ctx.log("The account exists; setting its password");
      await cdp.fill('[data-auto-id="ACCOUNT_CREATED_SCREEN"] input#password', ctx.profile.accountPassword, { keyByKey: true });
      await cdp.click('[data-auto-id="ACCOUNT_CREATED_SCREEN"] button#login-submit-button');
      return "submitted";
    }
    const code = [{ selector: '[data-auto-id="ACCOUNT_VERIFICATION_SCREEN"] input', what: "the code adidas emailed you", emailed: true }];
    if (screen === "ACCOUNT_VERIFICATION_SCREEN" && (await handOffIfBlocked(ctx, code))) return "submitted";
    if (screen) {
      await ctx.handOff("adidas wants more to finish the new account (a password, your name or the code it emailed you). Finish it in the panel, then click Continue in the sidebar.");
    }
    return "submitted";
  },
} satisfies SignupAdapter;
