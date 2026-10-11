import { sfccSignup } from "./families/sfcc";

/** HYTEST safety footwear (Wolverine World Wide), on Salesforce Commerce Cloud's SiteGenesis: its form also requires a ZIP code and a terms box, and "Complete Registration" creates the account. */
export default sfccSignup("hytest-signup", "HYTEST", "https://www.hytest.com/en/register");
