import { fillSteps } from "../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../adapters/types";
import { clickLink } from "../adapters/kit/links";

const START_URL = "https://www.carhartt.com/login";
const CREATE_LINK = /^not a member yet\? create account$/i;

/**
 * Clicks the sign-in dialog's link to the create form. Now and then (on 3 of 7 loads seen)
 * /login brings the home page without the dialog, and nothing on it opens the form: the address
 * is then opened again, twice at most.
 */
async function openCreateForm(ctx: AdapterContext): Promise<void> {
  for (let load = 1; ; load++) {
    try {
      await clickLink(ctx.cdp, CREATE_LINK, 20_000);
      return;
    } catch (err) {
      if (load === 3 || !(err instanceof Error && err.message.startsWith("Couldn't find"))) throw err;
      ctx.log("The sign-in dialog didn't open, opening the page again");
      await ctx.cdp.goto(START_URL);
    }
  }
}

/**
 * Carhartt's /login address opens its sign-in dialog (SAP Customer Data Cloud, formerly Gigya)
 * over the home page; its "Not a member yet? Create Account" link swaps in the create form:
 * email, password twice, first and last name, an optional phone, ZIP, then an optional
 * Groundbreakers loyalty box (which would also agree to its emails and texts) and an optional
 * deals-emails box, both left as they are. The form's terms and privacy consents are hidden and
 * already given; "Create Account" agrees to them by the click itself. Above the button sits
 * SAP's own "I'm not a robot" box (no CAPTCHA frame), and the button stays greyed out until it
 * is ticked: a CAPTCHA at the submit, which the run leaves for the user to tick once the form is
 * filled.
 * The phone is only a contact field here: no texts box depends on it.
 */
export default {
  kind: "signup",
  id: "carhartt-signup",
  name: "Carhartt",
  startUrl: START_URL,
  allowedDomains: ["carhartt.com"],
  captchaAtSubmit: true,
  async fill(ctx) {
    await openCreateForm(ctx);
    await ctx.cdp.waitFor('form.gigya-register-form input[name="passwordRetype"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: "form.gigya-register-form", maxSteps: 2 });
  },
} satisfies SignupAdapter;
