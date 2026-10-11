import { sfccSignup } from "./families/sfcc";

/** Silver Jeans Co., on Salesforce Commerce Cloud: its form adds a terms box, which is ticked, and an optional rewards box left as it is; "Submit" creates the account. */
export default sfccSignup("silver-jeans-signup", "Silver Jeans", "https://www.silverjeans.com/login?action=register");
