import { saysAccountExists } from "../../adapters/accountExists";
import { declineCookies, type CookieBanner } from "../../adapters/kit/cookieBanner";
import type { SiteQuestion } from "../../adapters/questions";
import { fillSteps, waitForSettledPage, type FillOutcome } from "../../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../../adapters/types";

/**
 * Magento's create form, whatever the theme calls it (Luma's and Hyvä's form#form-validate,
 * others' form#accountcreate): the one posting to the customer module's createpost. A store may
 * route that module elsewhere (Star Furniture's /myaccountpages/account/createpost/).
 */
const FORM = 'form[action*="/account/createpost"]';

/** Whether the create form shows: a store's other pages can carry it hidden, in a sign-in pop-up (Bulk Reef Supply's account page). */
const FORM_SHOWN = `[...document.querySelectorAll(${JSON.stringify(FORM)})].some(f => f.getClientRects().length > 0)`;

/** Fields Magento's validation (data-validate, required-entry) requires. */
const REQUIRED = `${FORM} [data-validate*="required"], ${FORM} .required-entry`;

/** Magento's own words when the email has an account, shown over the create form it sends the browser back to. */
const EXISTS = /\bthere is already an account with this e-?mail address\b/i;

/** Magento's word that the account waits for the link it emailed ("You must confirm your account."). */
const CONFIRM = /\byou must confirm your account\b/i;

/** The error messages Magento shows over a page, Luma's and Hyvä's, not its success ones ("Thank you for registering"). */
const ERRORS = `[...document.querySelectorAll('.message-error, .message.error, [data-ui-id^="message-error"]')]
  .filter(el => el.getClientRects().length > 0).map(el => el.innerText.trim().replace(/\\s+/g, " ")).filter(Boolean).join(" ")`;

export interface MagentoStore {
  /** The store's cookie banner, where declineCookies' common wording doesn't answer it (CookieBanner). */
  cookies?: CookieBanner;
  /** What the store puts over its form before it is filled (a country or offer pop-up), closed here, before the cookie banner. */
  prepare?(ctx: AdapterContext): Promise<void>;
  /** The create button, where it doesn't read "Create an Account" or "Create Account". */
  submit?: RegExp;
  /** The store's own questions (StepRules.questions). */
  questions?: SiteQuestion[];
  /**
   * A required terms or consent box whose label won't take a click (Replay's and Peg Perego's are
   * mostly links to the policies, 4 Wheel Parts' lies under a layer): its own box is ticked before
   * the form is filled.
   */
  terms?: string;
  /**
   * The store emails a link that confirms the account (a store setting), from its own domain:
   * Gmail opens it once the account is sent (SignupAdapter.emailed). An account made before that
   * still waits for its link gets a new one sent (sendLinkAgain).
   */
  confirmLink?: boolean;
}

/**
 * Stores on Magento (Adobe Commerce), each with its own accounts. The create page,
 * /customer/account/create/ under the store's own path, is one form posting to createpost:
 * first and last name, email, the password twice, and whatever the store adds (a date of birth,
 * a phone, its own terms box, which is ticked). Its newsletter box is unticked where the store
 * ticks it, and "Allow remote shopping assistance" and "Remember Me" are left as they are. Its
 * button ("Create an Account" on most) creates the account and opens the signed-in account page;
 * a store set to confirm accounts sends the browser to its sign-in page instead, saying "You must
 * confirm your account", and emails a link (MagentoStore.confirmLink). A refused form comes back
 * with Magento's message over it: "There is already an account with this email address" is an
 * existing account, and any other goes to the user. A browser signed in to the store is sent on to
 * its account page, an account made before this run. Many stores carry an invisible reCAPTCHA,
 * which asks nothing unless it turns into a challenge, which goes to the user. A cookie banner is
 * declined.
 */
export function magentoSignup(id: string, name: string, startUrl: string, store: MagentoStore = {}): SignupAdapter {
  const host = new URL(startUrl).hostname;
  const domain = host.split(".").slice(-2).join(".");
  return {
    kind: "signup",
    id,
    name,
    startUrl,
    allowedDomains: [domain],
    ...(store.confirmLink ? { emailed: { from: [domain], link: domain } } : {}),
    async fill(ctx) {
      const { cdp } = ctx;
      await cdp.waitUntil(`!!document.querySelector(${JSON.stringify(FORM)}) || ${ACCOUNT_PAGE}`, 30_000, "the create-account form");
      if (await cdp.evaluate<boolean>(ACCOUNT_PAGE)) {
        ctx.log("The store opened its account page, signed in, so there is an account and nothing to create");
        return "existing-account";
      }
      await store.prepare?.(ctx);
      if (store.terms) await cdp.evaluate(`(b => b && !b.checked && b.click())(document.querySelector(${JSON.stringify(store.terms)}))`);
      await declineCookies(cdp, { timeoutMs: 4000, ...store.cookies });
      await cdp.waitFor(FORM, 15_000);
      // Luma keeps what it requires in its own validation rules rather than the required attribute.
      await cdp.evaluate(`void document.querySelectorAll(${JSON.stringify(REQUIRED)}).forEach(el => el.setAttribute("aria-required", "true"))`);
      const submit = store.submit ?? /^create (an )?account$/i;
      // One page, so there is never a button to advance with.
      const outcome = await fillSteps(ctx, { next: /(?!)/, submit, signUp: true, form: FORM, questions: store.questions, existingAccount: EXISTS, maxSteps: 2 });
      const made = outcome === "submitted" ? await afterCreate(ctx) : outcome;
      return made === "existing-account" && store.confirmLink && ctx.allowSubmit ? sendLinkAgain(ctx, startUrl) : made;
    },
  };
}

/**
 * For a store that confirms accounts by an emailed link, where the email has an account already:
 * Magento's page beside the create page that emails a new link ("Send confirmation link"). An
 * account still waiting for its link gets a new one, which Gmail then opens ("Please check your
 * email for confirmation key."); a confirmed one is an existing account ("This email does not
 * require confirmation.").
 */
async function sendLinkAgain(ctx: AdapterContext, startUrl: string): Promise<FillOutcome> {
  const { cdp } = ctx;
  const confirmed = /\bthis e-?mail does not require confirmation\b/i;
  await cdp.goto(startUrl.replace(/customer\/account\/create\/?$/, "customer/account/confirmation/"));
  const form = 'form[action*="/account/confirmation"], form:has(button.action.send)';
  await cdp.waitFor(form, 20_000);
  const outcome = await fillSteps(ctx, { next: /(?!)/, submit: /^send confirmation link$/i, signUp: true, form, existingAccount: confirmed, maxSteps: 2 });
  if (outcome !== "submitted") return outcome;
  await waitForSettledPage(cdp, null, 10_000);
  const page = await cdp.evaluate<string>("document.body?.innerText ?? \"\"");
  if (confirmed.test(page)) return "existing-account";
  if (!/\bplease check your e-?mail for (the )?confirmation\b/i.test(page)) {
    await ctx.handOff(`The store didn't say it sent a new confirmation link (its page: "${await cdp.evaluate<string>("document.title")}"). Send it from the panel, then click Continue in the sidebar.`);
    return "submitted";
  }
  ctx.log("The account waits for the link the store emails, so the store sent it again");
  return "submitted";
}

/** The store's own account pages, signed in: /customer/account/ (or its index), under any store path. */
const ACCOUNT_PAGE = `/\\/account\\/(index\\/?)?$/.test(location.pathname) && !(${FORM_SHOWN})`;

/**
 * Where the create button left the store: its account page or sign-in page (created), or the
 * create form again with Magento's message over it, which fillSteps can read as a new page once
 * the store has drawn the form anew.
 */
async function afterCreate(ctx: AdapterContext): Promise<FillOutcome> {
  const { cdp } = ctx;
  await waitForSettledPage(cdp, null, 10_000);
  // Hyvä draws its messages from a cookie once the page has loaded.
  const message = async () => {
    const deadline = Date.now() + 5000;
    for (;;) {
      const said = await cdp.evaluate<string>(ERRORS);
      if (said || Date.now() > deadline) return said;
      await cdp.sleep(500);
    }
  };
  if (!(await cdp.evaluate<boolean>(`/\\/account\\/create\\/?$/.test(location.pathname) && ${FORM_SHOWN}`))) {
    if (CONFIRM.test(await cdp.evaluate<string>("document.body?.innerText ?? \"\""))) ctx.log("The store says the account waits for the link it emailed");
    return "submitted";
  }
  const said = await message();
  if (EXISTS.test(said) || saysAccountExists(said)) {
    ctx.log("The store already has an account for this email, so there is nothing to create");
    return "existing-account";
  }
  await ctx.handOff(`The site hasn't created the account yet.${said ? ` It says: "${said}"` : ""} Fix anything it highlighted and create the account in the panel yourself, then click Continue in the sidebar.`);
  return "submitted";
}
