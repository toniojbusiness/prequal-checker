import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The signed-in account page. */
const DASHBOARD = 'location.pathname === "/account/dashboard.html"';

/** Thrown out of a hand-off on the account page. */
const MADE = Symbol("made");

/**
 * Woodworkers Source (lumber and woodworking), on its own Miva store. Its create page is one form
 * in two parts: "Step 1 of 2" takes the email and the password twice, and "Next" shows step 2 on
 * the same page, the ship-to name, address and phone; "Create Account" makes the account and opens
 * the signed-in "Customer Account Dashboard". That page carries a reCAPTCHA frame the global checks
 * take for a CAPTCHA to solve, so a hand-off on it means the account was made; a browser already
 * signed in is sent there from the create page too, an account made before this run. The page's
 * log-in form is a form of its own, never filled.
 */
export default {
  kind: "signup",
  id: "woodworkerssource-signup",
  name: "Woodworkers Source",
  startUrl: "https://www.woodworkerssource.com/create-account.html",
  allowedDomains: ["woodworkerssource.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = "form#acad_form";
    await ctx.cdp.waitUntil(`${DASHBOARD} || !!document.querySelector("${form} input#Customer_VerifyPassword")`, 30_000, "the create-account form");
    if (await ctx.cdp.evaluate<boolean>(DASHBOARD)) {
      ctx.log("Woodworkers Source already has this browser signed in to an account");
      return "existing-account";
    }
    const run = {
      ...ctx,
      handOff: async (reason: string) => {
        if (await ctx.cdp.evaluate<boolean>(DASHBOARD)) throw MADE;
        return ctx.handOff(reason);
      },
    };
    try {
      return await fillSteps(run, { next: /^next$/i, submit: /^create account$/i, signUp: true, form, maxSteps: 3 });
    } catch (err) {
      if (err !== MADE) throw err;
      ctx.log("Woodworkers Source opened the new account's dashboard");
      return "submitted";
    }
  },
} satisfies SignupAdapter;
