import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/** The registration form, apart from the header's sign-in box and the footer's email and text sign-ups. */
const FORM = "form.userRegForm";

/**
 * Dillard's "Create an Account" page is one form: email and password twice each, name, home
 * address, phone, and a "Sign me up for Dillard's emails" box that starts ticked and is left as
 * it is. Its create button is a link reading "Submit"; submitting agrees to the terms of use. The
 * click first checks the address with the site: a known address creates the account, one it
 * can't confirm opens an "ATTENTION" dialog ("Use This Address Anyway" or "Edit Address"), which
 * a real run leaves to the user. The footer's email and text sign-ups have "Submit" buttons too,
 * so the scan is kept to the registration form.
 */
export default {
  kind: "signup",
  id: "dillards-signup",
  name: "Dillard's",
  startUrl: "https://www.dillards.com/webapp/wcs/stores/servlet/UserRegistrationForm?langId=-1&storeId=301&catalogId=301",
  allowedDomains: ["dillards.com"],
  async fill(ctx) {
    await declineCookies(ctx.cdp, { reject: /^decline$/i });
    return fillSteps(ctx, {
      // One page, so there is never a button to advance with.
      next: /(?!)/,
      submit: /^submit$/i,
      signUp: true,
      form: FORM,
      maxSteps: 2,
      // The "Submit" link is an <a href="javascript:void(0)">, which scans only count as a button
      // once it says it is one.
      beforePage: async ({ cdp }) => {
        await cdp.evaluate(`void document.querySelector(${JSON.stringify(`${FORM} a.clickSubmit`)})?.setAttribute("role", "button")`);
      },
    });
  },
} satisfies SignupAdapter;
