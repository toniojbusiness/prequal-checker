import { waitForSettledPage } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { sfccSignup } from "./families/sfcc";

const STORE = sfccSignup("fullbeauty-brands-signup", "FullBeauty Brands (Avenue, Catherines, ELOQUII, FullBeauty, Jessica London, KingSize, OneStopPlus, Roaman's, Swimsuits For All, Woman Within, BrylaneHome)", "https://www.avenue.com/register", {
  cookies: { reject: /^reject unnecessary cookies$/i },
  tab: { button: /^create account$/i },
});

/**
 * FullBeauty Brands' stores (ELOQUII among them), one account across them all (a second store's create form answers
 * "Email Already Taken."), on Salesforce Commerce Cloud: Avenue's register page's "CREATE ACCOUNT"
 * shows the create form beside the sign-in one. A browser signed in is sent on to its My Account
 * page, which shows no sign-out the global check reads: an account made before. Its cookie banner
 * is answered "Reject unnecessary cookies", its offers box is unticked and its rewards box left as
 * it is.
 */
export default {
  ...STORE,
  category: "retail-apparel",
  async fill(ctx) {
    await waitForSettledPage(ctx.cdp, null, 10_000);
    if (await ctx.cdp.evaluate<boolean>(`/^\\/my-account\\b/.test(location.pathname)`)) {
      ctx.log("The site shows you signed in already, so there is an account and nothing to create");
      return "existing-account";
    }
    return STORE.fill(ctx);
  },
} satisfies SignupAdapter;
