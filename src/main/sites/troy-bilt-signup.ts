import { sfccSignup } from "./families/sfcc";

/** Troy-Bilt (MTD, its own accounts), on Salesforce Commerce Cloud: its form also requires a phone. */
export default sfccSignup("troy-bilt-signup", "Troy-Bilt", "https://www.troybilt.com/en_US/login?action=register");
