import { sfccSignup } from "./families/sfcc";

/** Chaps (Ralph Lauren's brand, its own accounts), on Salesforce Commerce Cloud's SiteGenesis: its account page's "Create Account" shows the create form. */
export default sfccSignup("chaps-signup", "Chaps", "https://www.chaps.com/on/demandware.store/Sites-Chaps-Site/en_US/Login-Show?action=register", { tab: { button: /^create account$/i } });
