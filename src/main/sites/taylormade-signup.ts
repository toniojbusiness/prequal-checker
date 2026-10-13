import { declineCookies } from "../adapters/kit/cookieBanner";
import { clickButton } from "../adapters/stepFiller";
import { sfccSignup } from "./families/sfcc";

/** TaylorMade Golf, on Salesforce Commerce Cloud: "Log In / Sign Up" opens its account panel, whose "Sign Up" shows the create form (name, email, password and a news box, left unticked). */
export default {
  ...sfccSignup("taylormade-signup", "TaylorMade Golf", "https://www.taylormadegolf.com/", {
    // Its cookie banner's "Cookie Settings" has no confirm button, so its plain "Reject" answers it, before the panel opens.
    prepare: async ({ cdp }) => {
      await declineCookies(cdp, { reject: /^reject$/i });
      await clickButton(cdp, /^log in \/ sign up$/i);
    },
    tab: { button: /^sign up$/i },
  }),
  category: "retail-sports",
};
