import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Paizo's own store: its sign-in page's "Create New Account" button opens the create form; its
 * create button makes the account.
 */
export default {
  kind: "signup",
  id: "paizo-signup",
  name: "Paizo",
  startUrl: "https://paizo.com/cgi-bin/WebObjects/Store.woa/wa/DirectAction/signIn?path=paizo/account",
  allowedDomains: ["paizo.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="zzz"]', 30_000);
    await clickButton(ctx.cdp, /^create new account$/i);
    await ctx.cdp.waitUntil(`!document.querySelector('input[name="zzz"]') || document.querySelectorAll('input[type="password"]').length > 1`, 30_000, "the create form");
    return fillSteps(ctx, { next: /(?!)/, submit: /^(create (new )?account|submit|continue)$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
