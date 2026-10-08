import { clickButton, fillSteps, scanPage } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/**
 * Urban Outfitters, Anthropologie and Free People (URBN) share one storefront app but not
 * accounts: each brand has its own (its own api.<brand>.com, "set up a Free People account").
 * The login page's "Create an Account" button opens a dialog asking for an email, a mobile
 * number with its country code and, on some brands, a style or gender preference; its "Next"
 * texts a code to that number, and the code step's "Create Account" creates the account
 * (CreateAccountModal in the brand's app bundle). There is no password. US accounts are signed
 * up for marketing emails by the site's own terms; the optional extra brand boxes are left.
 * The sites put a bot check ("Slide right to secure your access") in front of the login page
 * now and then, which goes to the user.
 */
export function urbnSignup(id: string, name: string, domain: string, createLink: RegExp): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/login`,
    allowedDomains: [domain],
    testRunSideEffect: "texts a code to your phone once past its bot check",
    async fill(ctx) {
      await clickButton(ctx.cdp, createLink, 30_000);
      await ctx.cdp.waitFor("#create-account-emailAddress", 15_000);
      // The sign-in form behind the dialog has a "Next" of its own: only the dialog may be in reach.
      if ((await scanPage(ctx.cdp)).fields.some((f) => f.name === "sign-in-email-address")) {
        await ctx.handOff(`${name}'s sign-in form is still in reach next to its create-account form, so I can't tell their buttons apart. Create the account in the panel, then click Continue in the sidebar.`);
        return "final-step";
      }
      return fillSteps(ctx, { next: /^next$/i, submit: /^create account$/i, signUp: true, maxSteps: 4 });
    },
  };
}
