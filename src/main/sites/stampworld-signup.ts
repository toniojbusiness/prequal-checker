import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * StampWorld (online stamp catalogue and collector community), on its own site: /profiles/register/
 * (an Individual account) asks the email twice, a username, the country and state (the state list
 * fills once a country is picked) and the password twice, with the required "I have read and accept
 * Stampworld's Consent Policy" box, ticked, and "Yes - I would like to receive news from
 * StampWorld", left unticked; its "Register" button sends the form by script ("By registering, you
 * agree to our privacy policy and terms and conditions"). The header's sign-in form is never filled.
 */
export default {
  kind: "signup",
  id: "stampworld-signup",
  name: "StampWorld",
  startUrl: "https://www.stampworld.com/profiles/register/",
  allowedDomains: ["stampworld.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = 'form[name="registerForm"]';
    await ctx.cdp.waitFor(`${form} #id_confirm_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
