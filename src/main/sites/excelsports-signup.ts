import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The sign-up page, which sends a signed-in browser on to its account page. */
const SIGNUP = "https://www.excelsports.com/account/signup";

/** Whether the browser is signed in: the sign-up page then answers with a redirect. */
const SIGNED_IN = `fetch(${JSON.stringify(SIGNUP)}, { redirect: "manual", credentials: "include" }).then(r => r.type === "opaqueredirect")`;

/** Thrown out of a hand-off that finds the account made. */
const MADE = Symbol("made");

/**
 * Excel Sports (bike shop), on its own store: email, the password twice, country, name, address
 * and an optional day phone, one form; "Signup" makes the account and signs the browser in. It
 * then sends the browser to its account page over plain http, which the panel never loads, so
 * the page stays on the form: where the run would hand that form to the user, a browser the site
 * has signed in means the account was made. The run starts on the home page, as the sign-up page
 * itself sends a signed-in browser away, and a browser already signed in (an account made before
 * this run) is an existing account.
 */
export default {
  kind: "signup",
  id: "excelsports-signup",
  name: "Excel Sports",
  startUrl: "https://www.excelsports.com/",
  allowedDomains: ["excelsports.com"],
  category: "retail-sports",
  async fill(ctx) {
    if (await ctx.cdp.evaluate<boolean>(SIGNED_IN)) {
      ctx.log("Excel Sports already has this browser signed in to an account");
      return "existing-account";
    }
    await ctx.cdp.goto(SIGNUP);
    const form = "form#form-signup";
    await ctx.cdp.waitFor(`${form} input#customer-passwordconfirm`, 30_000);
    const run = {
      ...ctx,
      handOff: async (reason: string) => {
        if (await ctx.cdp.evaluate<boolean>(SIGNED_IN)) throw MADE;
        return ctx.handOff(reason);
      },
    };
    try {
      // One page, so there is never a button to advance with.
      return await fillSteps(run, { next: /(?!)/, submit: /^signup$/i, signUp: true, form, maxSteps: 2 });
    } catch (err) {
      if (err !== MADE) throw err;
      ctx.log("Excel Sports signed the browser in to the new account");
      return "submitted";
    }
  },
} satisfies SignupAdapter;
