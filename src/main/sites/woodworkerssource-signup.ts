import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Woodworkers Source (lumber and woodworking), on its own Miva store. Its create page is one form
 * in two parts: "Step 1 of 2" takes the email and the password twice, and "Next" shows step 2 on
 * the same page, the ship-to name, address and phone; "Create Account" makes the account. The
 * page's log-in form is a form of its own, never filled.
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
    await ctx.cdp.waitFor(`${form} input#Customer_VerifyPassword`, 30_000);
    return fillSteps(ctx, { next: /^next$/i, submit: /^create account$/i, signUp: true, form, maxSteps: 3 });
  },
} satisfies SignupAdapter;
