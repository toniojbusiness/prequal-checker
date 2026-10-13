import { declineCookies } from "../adapters/kit/cookieBanner";
import { withPasswordRule } from "../adapters/kit/password";
import { clickButton } from "../adapters/stepFiller";
import { sfccSignup } from "./families/sfcc";

/**
 * Its rule as its form gives it: "8 - 20 characters, containing at least 3 of the following types:
 * Lower case letters (a-z), Upper case letters (A-Z), Numbers (i.e. 0-9)", so all three, and
 * only those, as it lists no other kind (it turned the main password down).
 */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[A-Za-z0-9]{8,20}$/;

const STORE = sfccSignup("taylormade-signup", "TaylorMade Golf", "https://www.taylormadegolf.com/", {
  // Its cookie banner's "Cookie Settings" has no confirm button, so its plain "Reject" answers it, before the panel opens.
  prepare: async ({ cdp }) => {
    await declineCookies(cdp, { reject: /^reject$/i });
    await clickButton(cdp, /^log in \/ sign up$/i);
  },
  tab: { button: /^sign up$/i },
});

/** TaylorMade Golf, on Salesforce Commerce Cloud: "Log In / Sign Up" opens its account panel, whose "Sign Up" shows the create form (name, email, password and a news box, left unticked). */
export default {
  ...STORE,
  category: "retail-sports",
  fill: (ctx) => STORE.fill(withPasswordRule(ctx, PASSWORD_RULE, "TaylorMade takes only passwords of 8 to 20 letters and digits, with a lower and an upper case letter and a digit")),
} satisfies typeof STORE;
