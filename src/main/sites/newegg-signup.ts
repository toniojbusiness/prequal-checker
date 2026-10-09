import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickLink } from "../adapters/kit/links";

/**
 * The page carries two unlabelled decoy boxes ("dummyloginame", "dummypassword") beside the real
 * ones, for browsers' autofill (seen in a real run): left empty, so the password goes only into
 * the real box.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "decoy", ask: [/\bdummy(loginame|password)\b/], controls: ["text"], answer: () => leave() }];

/**
 * Newegg's sign-in page (secure.newegg.com/identity/signin) works only with the token the shop
 * hands out on the way there, so the run opens the home page and follows its account link (an
 * icon without text) to "Sign In", then "New to Newegg? Sign Up". The sign-up page asks for
 * "First and Last Name" in one box, email, an optional mobile number and a password, ending in
 * "SIGN UP", which agrees to the terms by the click itself. The "Subscribe for exclusive e-mail
 * offers and discounts" box is left as it is. The form also holds unlabelled decoy boxes
 * ("dummyloginame", "dummypassword") for password managers, which stay empty.
 */
export default {
  kind: "signup",
  id: "newegg-signup",
  name: "Newegg",
  startUrl: "https://www.newegg.com/",
  allowedDomains: ["newegg.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('a[href*="secure.newegg.com/login/signin"]', 30_000);
    await ctx.cdp.click('a[href*="secure.newegg.com/login/signin"]');
    await ctx.cdp.waitUntil(`location.pathname === "/identity/signin"`, 30_000, "Newegg's sign-in page");
    // The link is a script's ("#"), which does nothing until the page has finished setting up.
    for (let attempt = 1; ; attempt++) {
      await ctx.cdp.sleep(2000);
      await clickLink(ctx.cdp, /^sign up$/i);
      try {
        await ctx.cdp.waitUntil(`location.pathname === "/identity/signup"`, 8000, "Newegg's sign-up page");
        break;
      } catch (err) {
        if (attempt === 3) throw err;
      }
    }
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
