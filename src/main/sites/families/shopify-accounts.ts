import { clickLink } from "../../adapters/kit/links";
import { clickButtonIfShown } from "../../adapters/kit/popups";
import { fillSteps, waitForSettledPage } from "../../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../../adapters/types";
import { DEEP, type Cdp } from "../../cdp";

/** The store's email box. */
const EMAIL_BOX = 'input[type="email"], input[name="email"], input[autocomplete="email"]';

/** Clicks Shop's card's "Use email instead", a button or a link, if it shows; returns whether it did. */
async function clickUseEmailInstead(cdp: Cdp): Promise<boolean> {
  const clicked =
    (await clickButtonIfShown(cdp, /^use email instead$/i, 2000)) ||
    (await clickLink(cdp, /^use email instead$/i, 2000).then(
      () => true,
      (err) => {
        if (err instanceof DOMException && err.name === "AbortError") throw err;
        return false;
      },
    ));
  if (clicked) await waitForSettledPage(cdp, null, 5000);
  return clicked;
}

/**
 * An email that has a Shop account turns the email page into Shop's "Continue with shop" card,
 * with the email on it, as it is typed (since October 2026), which hides the store's "Continue":
 * the card's "Use email instead" sends the email on to the store's own code page. So the email is
 * typed first here, and the card, if it comes, is answered before the filler takes the page. Shop
 * is never signed in to. `click` is clickUseEmailInstead, but in tests.
 */
export async function useEmailInstead(ctx: AdapterContext, click = clickUseEmailInstead): Promise<void> {
  const { cdp } = ctx;
  try {
    await cdp.waitFor(EMAIL_BOX, 15_000);
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    return; // Not the email page: the filler judges it.
  }
  // Key by key, as Shop looks the address up as it is typed.
  await cdp.fill(EMAIL_BOX, ctx.profile.email, { keyByKey: true });
  try {
    // Shop's lookup can take several seconds to answer.
    await cdp.waitUntil(`(() => { ${DEEP} return /\\buse email instead\\b/i.test(document.body?.innerText ?? ""); })()`, 10_000, "Shop's card");
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    return; // No card: the store's own "Continue" is there for the filler.
  }
  // "Use email instead" sends the email on at once, with the page's "Email me with news and
  // offers" as it is: unticked first, as the filler would.
  const unticked = await cdp.evaluate<number>(`(() => { ${DEEP}
    const boxes = deepAll('input[type="checkbox"]').filter(el => el.checked && /\\b(news|offers)\\b/i.test(el.labels?.[0]?.innerText ?? el.getAttribute("aria-label") ?? ""));
    boxes.forEach(el => el.click());
    return boxes.length;
  })()`);
  if (unticked) ctx.log("Email me with news and offers: an optional marketing box the site had ticked, so it is unticked");
  if (await click(cdp)) ctx.log("Shop offered to sign in with this email: used the email instead");
  else ctx.log("Shop offered to sign in with this email, but its \"Use email instead\" took no click");
}

/**
 * Stores on Shopify's customer accounts, served from the store's own account domain
 * (account.reebok.com, accounts.allbirds.com) or from Shopify's own host, shopify.com. Each
 * store keeps its own accounts. There is no password and no separate sign-up: the store's
 * /account redirects, through a shop.app check for a Shop session, to one "Sign in or create an
 * account" email page, whose "Continue" emails a 6-digit code ("Enter code"); the account
 * exists once that code is submitted, which the user does. "Continue with" Shop is never
 * clicked. The page's "Submit" is a hidden enter-key button, not a step. Some stores open their
 * home page, signed in, once the code is in (Fenty Beauty's), rather than the account's pages:
 * any of the store's own pages but its sign-in counts as signed in (see signedInAt). An email that already
 * has an account gets the same code and is signed in, so the run can't tell the two apart. Most
 * stores pre-tick "Email me with news and offers", which is unticked.
 *
 * A store on shopify.com passes "shopify.com" as accountHost and its Shopify shop id (the
 * number in shopify.com/authentication/<shopId>/login), so only that store's
 * shopify.com/<shopId>/account counts as signed in. Such a store's own /account/login and
 * /account/register are sign-in pages, not the account.
 *
 * Gmail reads the code (see SignupAdapter.emailed) from the store's own domain or Shopify's
 * mailer, shopifyemail.com, which sends a store's account emails until the store sets up a
 * sender of its own.
 */
export function shopifyAccountsSignup(id: string, name: string, domain: string, accountHost: string, shopId?: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/account`,
    allowedDomains: accountHost.endsWith(`.${domain}`) ? [domain, "shop.app"] : [domain, accountHost, "shop.app"],
    testRunSideEffect: "emails you a verification code",
    emailed: { from: [domain, "shopifyemail.com"] },
    async fill(ctx) {
      /** Whether the panel shows the store's account, signed in; `onAccountHost`: there, not at the store's /account it redirects from. */
      const signedIn = async (onAccountHost = false) => {
        const url = new URL(await ctx.cdp.evaluate<string>("location.href"));
        const store = !onAccountHost && (url.host === domain || url.host.endsWith(`.${domain}`));
        return shopId
          ? url.host === accountHost
            ? url.pathname.startsWith(`/${shopId}/account`)
            : store && url.pathname.startsWith("/account") && !/^\/account\/(login|register)/.test(url.pathname)
          : url.host === accountHost
            ? !url.pathname.startsWith("/authentication")
            : store && url.pathname.startsWith("/account");
      };
      // A session from an earlier sign-in opens the account itself, and stays there: it was there
      // before this run.
      await waitForSettledPage(ctx.cdp, null, 10_000);
      if ((await signedIn(true)) && (await ctx.cdp.sleep(3000), await signedIn(true))) {
        ctx.log("Already signed in to this store's account, so there is nothing to create");
        return "existing-account";
      }
      // The store's /account sends a visitor on to the email page: the run starts there, as only the
      // new account is at /account once the code is in. One signed in stays at /account (e.l.f.'s,
      // once its account was made): an account made before this run.
      const atStoreAccount = `/^\\/account\\/?$/.test(location.pathname) && /^(www\\.)?${domain.replace(/\./g, "\\.")}$/.test(location.host)`;
      try {
        await ctx.cdp.waitUntil(`!(${atStoreAccount})`, 20_000, "the store's email page");
      } catch (err) {
        if (!(await ctx.cdp.evaluate<boolean>(atStoreAccount))) throw err;
        ctx.log("Already signed in to this store's account, so there is nothing to create");
        return "existing-account";
      }
      // Once the code is in, from Gmail or the user, the store opens the new account's pages, whose
      // footer can carry a newsletter email box that must never be filled (e.l.f.'s).
      const host = (h: string) => h.replace(/\./g, "\\.");
      const storePages = `(www\\.)?${host(domain)}/(?!account/(login|register)|customer_authentication|authentication|challenge|password)`;
      const signedInAt = new RegExp(shopId
        ? `^https://(${host(accountHost)}/${shopId}/account|${storePages})`
        : `^https://(${host(accountHost)}/(?!authentication)|${storePages})`);
      await useEmailInstead(ctx);
      const outcome = await fillSteps(ctx, { next: /^continue$/i, submit: /^submit$/i, signUp: true, signedInAt, maxSteps: 3 });
      return outcome === "unrecognized-page" && (await signedIn()) ? "submitted" : outcome;
    },
  };
}
