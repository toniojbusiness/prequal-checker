import { handOffIfBlocked, IMPERVA_CHALLENGE } from "../adapters/guards";
import { clickLink } from "../adapters/kit/links";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * One H-E-B account signs in at H-E-B, Central Market, Favor, Joe V's Smart Shop, Mi Tienda and
 * True Texas BBQ ("You can use this account to log in at ..."), kept by accounts.heb.com. The
 * store's /my-account/login redirects to its "Log in" page, whose "Create one" link opens "Sign
 * up for an account": first and last name, email and a mobile number on one page, no password
 * (the log-in page offers an emailed one-time code as well as a password). "Create account"
 * creates it; "I agree to the H-E-B Terms & Conditions and acknowledge the Privacy Policy" is
 * wording beside it, not a box. The page shows no texts or offers consent for the number. Seen in
 * a real run: the account then asks to "Enter verification code", six boxes for a code emailed
 * from accounts.heb.com, and "Verify"; Gmail types it (see SignupAdapter.emailed).
 * H-E-B's bot protection (Imperva) can put its challenge in place of the log-in page, which goes
 * to the user, at the start and again if it shows at "Create account".
 */
export default {
  kind: "signup",
  id: "heb-signup",
  name: "H-E-B",
  startUrl: "https://www.heb.com/my-account/login",
  allowedDomains: ["heb.com"],
  emailed: { from: ["heb.com"], confirm: /^verify$/i },
  async fill(ctx) {
    await ctx.cdp.waitUntil(`!!document.querySelector(${JSON.stringify(`a[href*="/register"], ${IMPERVA_CHALLENGE}`)})`, 30_000, "the log-in page");
    await handOffIfBlocked(ctx);
    await clickLink(ctx.cdp, /^create one$/i, 30_000);
    await ctx.cdp.waitFor('input[name="firstName"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
