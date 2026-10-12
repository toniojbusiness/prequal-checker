import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickIfShown } from "../adapters/kit/popups";

/** The create form, told from the sign-in form beside it by its password confirmation box. */
const FORM = 'form:has(input[name="registerPasswordConfirmation"])';

/** The create form's email box, which the page empties once the account is made. */
const EMAIL_BOX_EMPTY = `(() => { const box = document.querySelector('${FORM} input[name="email"]'); return !!box && box.value === ""; })()`;

/**
 * The page's own wording for an email that already has an account, including one still waiting
 * for its activation link ("Hit the brakes! Your account hasn't been verified.").
 */
const EXISTING_ACCOUNT = /\balready (exists|registered|in use)\b|\balready have an account\b|\byour account hasn['’]t been verified\b/i;

/**
 * Trek's SAP Commerce store (one Trek account for trekbikes.com and Electra): its login page holds
 * "Returning visitors" sign-in and, beside it, the "New visitors" create form: first and last
 * name, email, a password twice, optional Trek and Electra mailing boxes (unticked) and the
 * required privacy policy box (ticked). "Create an account" stays greyed out until the form is
 * complete, then makes the account and emails a link to activate it, to open from the email
 * (Gmail's reader found no Trek link in it to open). The page stays where it is: on success its script shows the site's message and empties
 * the form, on a refusal it keeps the form and shows why, so the run clicks the button itself and
 * reads which happened. Its Cookiebot dialog covers the form until answered: "Deny" keeps the
 * optional cookies off.
 */
export default {
  kind: "signup",
  id: "trek-signup",
  name: "Trek / Electra",
  startUrl: "https://electra.trekbikes.com/us/en_US/login",
  allowedDomains: ["trekbikes.com"],
  category: "retail-sports",
  async fill(ctx) {
    const { cdp } = ctx;
    await cdp.waitFor(FORM, 30_000);
    await clickIfShown(cdp, "#CybotCookiebotDialogBodyButtonDecline", 8000);
    // One form, so there is never a button to advance with. It is filled up to its create
    // button, which the run then clicks itself.
    const filled = await fillSteps({ ...ctx, allowSubmit: false }, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form: FORM, maxSteps: 2 });
    if (filled !== "final-step" || !ctx.allowSubmit) return filled;
    ctx.log('Page 1: everything is filled, clicking "Create an account"');
    await clickButton(cdp, /^create an account$/i);
    try {
      await cdp.waitUntil(EMAIL_BOX_EMPTY, 30_000, "the form to empty");
      return "submitted";
    } catch {
      // The site's message shows in a callout above the form.
      const text = await cdp.evaluate<string>(`[...document.querySelectorAll('[class*="callout"]')].map((el) => el.innerText).join(" ")`);
      if (EXISTING_ACCOUNT.test(text)) {
        ctx.log("Page 1: the site already has an account for this email, so there is nothing to create");
        return "existing-account";
      }
      await ctx.handOff('The site hasn\'t created the account yet. Fix anything it highlighted and click "Create an account" in the panel yourself, then click Continue in the sidebar.');
      return "submitted";
    }
  },
} satisfies SignupAdapter;
