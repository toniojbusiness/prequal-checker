import { clickButtonIfShown } from "../adapters/kit/popups";
import { sfccSignup } from "./families/sfcc";

/** Stella McCartney, on Salesforce Commerce Cloud: its shipping-country pop-up is closed with "Continue to shop", and its form requires a box consenting to its analysis of shopping habits. */
export default sfccSignup("stella-mccartney-signup", "Stella McCartney", "https://www.stellamccartney.com/us/en/login?action=register", {
  prepare: async ({ cdp }) => void (await clickButtonIfShown(cdp, /^continue to shop$/i, 4000)),
});
