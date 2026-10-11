import { sfccSignup } from "./families/sfcc";

/** Brine (lacrosse; its account is a Warrior one), on Salesforce Commerce Cloud: its form adds a required agreement box, which is ticked. */
export default sfccSignup("brine-signup", "Brine", "https://www.brine.com/on/demandware.store/Sites-brine_us-Site/default/Login-Show?action=register");
