import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Albertsons Companies' banners (Albertsons, Safeway, Vons, Jewel-Osco, Acme, Shaw's and the
 * rest the page lists as its trusted banner domains) share one account, kept by
 * ciam.albertsons.com: each banner's /account/short-registration.html is the same "Welcome!"
 * form. It has no password. Its first step asks for first and last name, a mobile number (the
 * account's sign-in, required) and an email, with two optional boxes left as they are: "Text me
 * offers and promotions" and "Email me offers, surveys and special promotions". "Continue"
 * (greyed out until the form is complete) texts a six-digit code to the number ("Did you get our
 * text?"; the page can switch to an emailed one), which the user enters; "Create Account"
 * beside it creates the account ("By pressing Create Account, you acknowledge you have read our
 * Terms of Use"). That second step is unseen here, since reaching it sends the code, so its code
 * box is also named below in case the global code checks don't know it. "Continue with Google"
 * is never clicked. The cookie banner is answered "Necessary only".
 */
export default {
  kind: "signup",
  id: "albertsons-signup",
  name: "Albertsons, Safeway",
  startUrl: "https://www.albertsons.com/account/short-registration.html",
  allowedDomains: ["albertsons.com"],
  testRunSideEffect: "texts you a verification code",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="emailAddress"]', 30_000);
    await declineCookies(ctx.cdp, { reject: /^necessary only$/i });
    return fillSteps(ctx, {
      next: /^continue$/i,
      submit: /^create account$/i,
      signUp: true,
      maxSteps: 4,
      blockers: [{ selector: 'input[name*="otp" i], input[id*="otp" i]', what: "the code it texted you" }],
    });
  },
} satisfies SignupAdapter;
