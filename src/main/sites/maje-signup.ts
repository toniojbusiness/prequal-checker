import { sfccSignup } from "./families/sfcc";

/** Maje (SMCP), on Salesforce Commerce Cloud: its form asks for a title and a birthday, and its required privacy box is ticked; "Create my account" creates the account. */
export default sfccSignup("maje-signup", "Maje", "https://us.maje.com/en/login?action=register");
