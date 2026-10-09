import { declineCookies } from "../adapters/kit/cookieBanner";
import { clickButton, fillSteps, waitForSettledPage } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The create-account form, apart from the "Create Account" tab above it. Not the log-in form,
 * which keeps a password box even while it shows only its email box.
 */
const FORM = 'form:has(input[type="checkbox"]):not(:has(input[type="password"]))';

/**
 * Anker's accounts are kept by Anker Passport (passport.anker.com, app "ankerus"). Its page
 * opens on the "Login" tab; the "Create Account" tab swaps in the create form: an email box, a
 * "Get news, offers and surveys from Anker Group (opt-out anytime)" box, left as it is, and a
 * "By continuing, you agree to the Terms of Use and Privacy Notice" box, which is ticked. The
 * form's own "Create Account" creates the account with no password: the site then says
 * "Activate your account" and emails the address a link to verify it, after which the password
 * is set. A known email gets "Email already registered". The cookie banner, which covers the page
 * until it is answered, is answered "Accept Only Essential Cookies". The social sign-ins are
 * never clicked.
 * Once it is sent, Gmail opens the emailed link in the panel (see SignupAdapter.emailed). A
 * browser already signed in to Passport is sent on from its log-in page to Passport's own account
 * page (passport.anker.com/account), or to the store's account through Shopify's multipass
 * sign-in on ankerus.myshopify.com: an account made before this run.
 */
export default {
  kind: "signup",
  id: "anker-signup",
  name: "Anker",
  startUrl: "https://passport.anker.com/login?app=ankerus",
  allowedDomains: ["anker.com", "ankerus.myshopify.com"],
  emailed: { from: ["anker.com"], link: "anker.com" },
  async fill(ctx) {
    await waitForSettledPage(ctx.cdp, null, 10_000);
    if (!(await ctx.cdp.evaluate<string>("location.href")).startsWith("https://passport.anker.com/login")) {
      ctx.log("Already signed in to Anker Passport, so there is nothing to create");
      return "existing-account";
    }
    await declineCookies(ctx.cdp, { reject: /^accept only essential cookies$/i, timeoutMs: 15_000 });
    // The tab: the form's own button of the same name isn't drawn until it is chosen.
    await clickButton(ctx.cdp, /^create account$/i, 30_000);
    await ctx.cdp.waitFor(FORM, 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form: FORM,
      existingAccount: /\bemail already registered\b/i,
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
