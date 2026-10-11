import { sfccSignup } from "./families/sfcc";

/** Fisher & Paykel, on Salesforce Commerce Cloud: its form adds a terms box, which is ticked; "Register" creates the account. */
export default sfccSignup("fisher-paykel-signup", "Fisher & Paykel", "https://www.fisherpaykel.com/on/demandware.store/Sites-FisherPaykelUS-Site/en_US/Login-Show?action=register");
