import { declineCookies } from "../adapters/kit/cookieBanner";
import { choice } from "../adapters/questions";
import { clickButton, fillSteps, scanPage, waitForSettledPage } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The registration form, opened in place on the login page: the form holding its profile password box. */
const FORM = 'form:has(input[type="password"][name^="dwfrm_profile"])';

/** The store's message, beside the form it keeps, for an email that has an account. */
const EXISTING_ACCOUNT = /\be-?mail already taken\b/i;

/** Set on the page before "REGISTER", and gone once the store loads its next page. */
const MARK = "__pqBeforeRegister";

/**
 * Natura Bissé, on Salesforce Commerce Cloud's SiteGenesis: its login page's "REGISTER" opens the
 * registration form in place: a title, first and last name, email, a phone with its required
 * dialling code ("Prefix *"), +(1) for a US number, a password twice and a required privacy box,
 * ticked. The form's own "REGISTER" creates the account and the store loads the login page's
 * address again, which opens the registration form once more, so the run tells a made account by
 * that load, and a refused form by the page staying with the store's message ("E-mail already
 * taken" for an email that has an account). A welcome email
 * follows. The footer's newsletter form has its own required privacy box, never ticked. Its
 * cookie banner is answered "REJECT OPTIONALS".
 */
export default {
  kind: "signup",
  id: "natura-bisse-signup",
  name: "Natura Bissé",
  startUrl: "https://www.naturabisse.com/us/en/account-login?action=register",
  allowedDomains: ["naturabisse.com"],
  category: "retail-beauty",
  platform: "sfcc",
  async fill(ctx) {
    const { cdp } = ctx;
    await waitForSettledPage(cdp, null, 10_000);
    await declineCookies(cdp, { reject: /^reject optionals$/i });
    await clickButton(cdp, /^register$/i);
    await cdp.waitFor(FORM, 30_000);
    const rules = {
      next: /(?!)/,
      submit: /^register$/i,
      signUp: true,
      form: FORM,
      questions: [{ id: "phoneCountryCode", ask: [/^prefix\b/], controls: ["select" as const], answer: () => choice(/^\+\(1\)$/) }],
      maxSteps: 2,
    };
    // One form, filled up to its button, which the run then clicks itself.
    const filled = await fillSteps({ ...ctx, allowSubmit: false }, rules);
    if (filled !== "final-step" || !ctx.allowSubmit) return filled;
    ctx.log('Page 1: everything is filled, clicking "REGISTER"');
    const create = (await scanPage(cdp, FORM)).buttons.find((b) => rules.submit.test(b.text));
    if (!create) throw new Error('The registration form lost its "REGISTER" button');
    await cdp.evaluate(`window.${MARK} = true`);
    await cdp.click(`[data-pq-id="${create.pqId}"]`);
    const loaded = await cdp.waitUntil(`!window.${MARK}`, 30_000, "the next page").then(() => true, () => false);
    if (loaded) return "submitted";
    if (EXISTING_ACCOUNT.test(await cdp.evaluate<string>("document.body.innerText"))) {
      ctx.log("Page 1: the site already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    await ctx.handOff('The site hasn\'t created the account yet. Fix anything it highlighted and click "REGISTER" in the panel yourself, then click Continue in the sidebar.');
    return "submitted";
  },
} satisfies SignupAdapter;
