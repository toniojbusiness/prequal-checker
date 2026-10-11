import { sfccSignup } from "./families/sfcc";

/** Red Kap (workwear), on Salesforce Commerce Cloud: its form also requires a phone and a terms box, which is ticked. */
export default sfccSignup("red-kap-signup", "Red Kap", "https://www.redkap.com/login?action=register");
