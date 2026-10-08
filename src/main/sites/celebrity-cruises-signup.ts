import type { SignupAdapter } from "../adapters/types";
import { fillRoyalCaribbeanGroupSignup } from "./families/royal-caribbean-group";

/**
 * Celebrity Cruises runs Royal Caribbean Group's account app (brand "C"), so its sign-up is
 * Royal Caribbean's: sign-in page, "Create an account", one form ending in "Create account".
 * The app signs in per brand (its identity service gets brand "C"), so the account is
 * Celebrity's own and gets its own adapter.
 */
export default {
  kind: "signup",
  id: "celebrity-cruises-signup",
  name: "Celebrity Cruises",
  startUrl: "https://www.celebritycruises.com/myaccount/signin",
  allowedDomains: ["celebritycruises.com"],
  fill: fillRoyalCaribbeanGroupSignup,
} satisfies SignupAdapter;
