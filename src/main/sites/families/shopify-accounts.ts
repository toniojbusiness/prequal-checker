import { fillSteps, waitForSettledPage } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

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
      const outcome = await fillSteps(ctx, { next: /^continue$/i, submit: /^submit$/i, signUp: true, signedInAt, maxSteps: 3 });
      return outcome === "unrecognized-page" && (await signedIn()) ? "submitted" : outcome;
    },
  };
}
