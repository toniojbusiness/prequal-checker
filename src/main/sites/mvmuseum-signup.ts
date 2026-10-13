import { clickButtonIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Martha's Vineyard Museum, on its ticketing site: its sign-up form asks mobile, email, password
 * twice and first and last name. "Create and login" makes the free ticketing account and signs in.
 * Its cookie notice offers only "Accept". Its boxes have no name, id or label (only placeholders), so
 * the run waits for its password box.
 */
export default {
  kind: "signup",
  id: "mvmuseum-signup",
  name: "Martha's Vineyard Museum",
  startUrl: "https://tickets.mvmuseum.org/event/signup",
  allowedDomains: ["mvmuseum.org"],
  category: "entertainment",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    await clickButtonIfShown(ctx.cdp, /^accept$/i, 5_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create and login$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
