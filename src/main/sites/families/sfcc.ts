import { saysAccountExists } from "../../adapters/accountExists";
import { declineCookies, type CookieBanner } from "../../adapters/kit/cookieBanner";
import { clickLink } from "../../adapters/kit/links";
import { check, type SiteQuestion } from "../../adapters/questions";
import { clickButton, fillSteps, waitForSettledPage, type FillOutcome } from "../../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../../adapters/types";

/**
 * A Salesforce Commerce Cloud create form, whatever the store calls it: the form holding a
 * password box of the platform's profile or register form (dwfrm_profile_login_password,
 * dwfrm_profileRegistration_login_password, dwfrm_register_login_password), never its sign-in
 * form's (dwfrm_login_password, or loginPassword).
 */
const FORM = 'form:has(input[type="password"]:is([name^="dwfrm_profile"], [name^="dwfrm_register"]))';

/** The create button, on most stores. */
const SUBMIT = /^(create (an |my )?account|register|sign up|submit|complete registration)$/i;

/** What a store says over its form when the email has an account (Colony Brands' and FullBeauty's "Email Address already taken."). */
const EXISTS = /\b(already (in use|registered|exists?|taken)|account (with (this|that) e-?mail( address)? )?already exists)\b/i;

/** The messages a store shows on its form once sent: SFRA's invalid-feedback and alerts, SiteGenesis' error boxes. */
const ERRORS = (form: string) => `[...document.querySelectorAll(${JSON.stringify(`${form} .invalid-feedback, ${form} .error-message, ${form} .alert-danger, ${form} [role="alert"], .error-form, .alert-danger`)})]
  .filter(el => el.getClientRects().length > 0).map(el => el.innerText.trim().replace(/\\s+/g, " ")).filter(Boolean).join(" ")`;

/**
 * A store's box that keeps the email off its marketing when ticked, worded as an opt-out (Chloé's
 * and Montblanc's "I do not wish to receive marketing information about your products"): ticked, as
 * a sign-up never opts in to marketing.
 */
export const TICK_MARKETING_OPT_OUT: SiteQuestion = {
  id: "marketingOptOut",
  ask: [/\bi do not wish to receive marketing\b/, /\bprefer not to receive mail from\b/],
  controls: ["checkbox"],
  answer: () => check(),
};

export interface SfccStore {
  /** The store's cookie banner, where declineCookies' common wording doesn't answer it (CookieBanner). */
  cookies?: CookieBanner;
  /** What the store puts over its form before it is filled (a country or offer pop-up), closed here, before the cookie banner. */
  prepare?(ctx: AdapterContext): Promise<void>;
  /** The create button, where it doesn't read as SUBMIT does. */
  submit?: RegExp;
  /** The create form, where FORM finds another first. */
  form?: string;
  /** A tab or link that shows the create form in place of the sign-in one: a button's or a link's text. */
  tab?: { button: RegExp } | { link: RegExp };
  /** The store's own questions (StepRules.questions), e.g. LEAVE_SFCC_PHONE. */
  questions?: SiteQuestion[];
  /** The store's own words for an email that has an account. */
  existingAccount?: RegExp;
}

/**
 * Stores on Salesforce Commerce Cloud, each with its own accounts: the register tab of the
 * Storefront Reference Architecture's login page (/login?action=register, form.registration
 * named dwfrm_profile) and SiteGenesis' registration page (form#RegistrationForm). The create
 * form is one page: first and last name, email (twice on some), the password (twice on most),
 * and whatever the store adds (a phone, a ZIP code, a birthday, its own terms box, which is
 * ticked). Email-list and text boxes are unticked where the store ticks them. Its button ("Create
 * Account" on most) creates the account and opens the signed-in account page; a store whose
 * reCAPTCHA turns the form down opens its Recaptcha-Fail page instead, which goes to the user. A form the store
 * refuses stays, with its message: an email that has an account is an existing account, and
 * anything else goes to the user. A browser signed in to the store is sent on from its login page
 * to its account, an account made before this run. A cookie banner is declined.
 */
export function sfccSignup(id: string, name: string, startUrl: string, store: SfccStore = {}): SignupAdapter {
  const host = new URL(startUrl).hostname;
  const domain = host.split(".").slice(-2).join(".");
  const form = store.form ?? FORM;
  const submit = store.submit ?? SUBMIT;
  const existingAccount = store.existingAccount ?? EXISTS;
  return {
    kind: "signup",
    id,
    name,
    startUrl,
    allowedDomains: [domain],
    async fill(ctx) {
      const { cdp } = ctx;
      await waitForSettledPage(cdp, null, 10_000);
      await store.prepare?.(ctx);
      await declineCookies(cdp, { timeoutMs: 4000, ...store.cookies });
      if (store.tab) {
        if ("button" in store.tab) await clickButton(cdp, store.tab.button);
        else await clickLink(cdp, store.tab.link);
      }
      await cdp.waitFor(form, 30_000);
      // One page, so there is never a button to advance with.
      const outcome = await fillSteps(ctx, { next: /(?!)/, submit, signUp: true, form, questions: store.questions, existingAccount, maxSteps: 2 });
      return outcome === "submitted" ? afterCreate(ctx, form, existingAccount) : outcome;
    },
  };
}

/**
 * Where the create button left the store: its account page (created), or the create form still
 * showing with the store's message, which a store drawing its errors beside the boxes can show
 * without fillSteps reading the page as unchanged.
 */
async function afterCreate(ctx: AdapterContext, form: string, existingAccount: RegExp): Promise<FillOutcome> {
  const { cdp } = ctx;
  const gone = `!document.querySelector(${JSON.stringify(form)}) || [...document.querySelectorAll(${JSON.stringify(form)})].every(f => f.getClientRects().length === 0)`;
  const left = await cdp.waitUntil(gone, 20_000, "the account page").then(() => true, () => false);
  // A store whose reCAPTCHA turns the form down sends the browser to its Recaptcha-Fail page
  // ("Invalid form submission"), away from the form, with no account made.
  if (left && (await cdp.evaluate<boolean>(`/\\/Recaptcha-Fail\\b/i.test(location.pathname) || /\\binvalid form submission\\b/i.test(document.body?.innerText ?? "")`))) {
    await ctx.handOff(`The site turned the form down as a bot check (its reCAPTCHA sent it to "Invalid form submission"), so the account wasn't created. Try again later in the panel, then click Continue in the sidebar.`);
    return "submitted";
  }
  if (left) return "submitted";
  const said = await cdp.evaluate<string>(ERRORS(form));
  if (existingAccount.test(said) || saysAccountExists(said)) {
    ctx.log("The store already has an account for this email, so there is nothing to create");
    return "existing-account";
  }
  await ctx.handOff(`The site hasn't created the account yet.${said ? ` It says: "${said}"` : ""} Fix anything it highlighted and create the account in the panel yourself, then click Continue in the sidebar.`);
  return "submitted";
}
