import { sfccSignup } from "./families/sfcc";

/** Cat Footwear (Wolverine World Wide, its own accounts), on Salesforce Commerce Cloud's SiteGenesis: its form also requires a ZIP code and a terms box, and "Complete Registration" creates the account. */
export default sfccSignup("cat-footwear-signup", "Cat Footwear", "https://www.catfootwear.com/account/register");
