import type { SignupAdapter } from "../types";
import { fillRoyalCaribbeanGroupSignup } from "./royalCaribbean";

/**
 * Celebrity Cruises runs Royal Caribbean Group's account app (brand "C"), so its sign-up is
 * Royal Caribbean's: sign-in page, "Create an account", one form ending in "Create account".
 * The app signs in per brand (its identity service gets brand "C"), so the account is
 * Celebrity's own and gets its own adapter.
 */
export const celebrityCruises: SignupAdapter = {
  kind: "signup",
  id: "celebrity-cruises-signup",
  name: "Celebrity Cruises",
  startUrl: "https://www.celebritycruises.com/myaccount/signin",
  allowedDomains: ["celebritycruises.com"],
  fill: fillRoyalCaribbeanGroupSignup,
};
