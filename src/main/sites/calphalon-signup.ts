import { handOffIfBlocked } from "../adapters/guards";
import { clickIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../adapters/types";

/**
 * Tags the "×" of Calphalon's email-offer pop-up ("Email Address", "Enter your phone number and
 * make it 25% off full price items", "Sign Up"), known by its sfis-email-input box, so it can be
 * clicked. The scan, kept to the create form, never holds the pop-up's buttons.
 */
const TAG_OFFER_CLOSE = `(() => {
  const shown = el => el.getClientRects().length > 0;
  const box = [...document.querySelectorAll('input[name="sfis-email-input"]')].find(shown);
  for (let el = box?.parentElement; el; el = el.parentElement) {
    const close = [...el.querySelectorAll("button")].find(b => shown(b) && b.innerText.trim() === "×");
    if (close) { close.setAttribute("data-pq-offer-close", ""); return true; }
  }
  return false;
})()`;

async function closeOfferPopup(ctx: AdapterContext): Promise<void> {
  if (!(await ctx.cdp.evaluate<boolean>(TAG_OFFER_CLOSE))) return;
  if (await clickIfShown(ctx.cdp, "[data-pq-offer-close]", 1000)) ctx.log("Closed an email-offer pop-up");
}

/**
 * Calphalon (Newell Brands, Salesforce Commerce Cloud) has no create-account page of its own: the
 * account menu's "Create Account" link, /login#register, lands on the home page with the
 * "Create an Account" dialog open. The dialog is one form: first and last name, email, a
 * password (8 or more characters with a number, an upper and a lower case letter and a symbol),
 * and two optional boxes, marketing emails and marketing SMS messages, both left as they are
 * (the form asks for no phone). "Create Account" creates the account. Cloudflare checks the
 * visitor ("Performing security verification") on a fresh session's first page, on 11 of 11
 * loads seen, and now and then on a later page; that goes to the user. The site's email-offer
 * pop-up can open over the page and is closed.
 */
export default {
  kind: "signup",
  id: "calphalon-signup",
  name: "Calphalon",
  startUrl: "https://www.calphalon.com/login#register",
  allowedDomains: ["calphalon.com"],
  platform: "sfcc",
  async fill(ctx) {
    const form = 'form:has(input[name="dwfrm_profile_customer_firstname"])';
    // The check replaces the page, so the form can't show until the user has passed it.
    await handOffIfBlocked(ctx);
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form,
      maxSteps: 2,
      // The pop-up opens a while after the page loads.
      beforePage: closeOfferPopup,
    });
  },
} satisfies SignupAdapter;
