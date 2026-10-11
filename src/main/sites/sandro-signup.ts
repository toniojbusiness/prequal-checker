import { sfccSignup } from "./families/sfcc";

/** Sandro (SMCP, its own accounts), on Salesforce Commerce Cloud: its form asks for a title, a birthday and a store preference, and its required privacy box is ticked; "Create my account" creates the account. */
export default sfccSignup("sandro-signup", "Sandro", "https://us.sandro-paris.com/on/demandware.store/Sites-Sandro-US-Site/en_US/Login-Show?action=register");
