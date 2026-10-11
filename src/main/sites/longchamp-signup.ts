import { sfccSignup } from "./families/sfcc";

/** Longchamp, on Salesforce Commerce Cloud: its form asks for a title, a country and a phone. */
export default sfccSignup("longchamp-signup", "Longchamp", "https://www.longchamp.com/on/demandware.store/Sites-Longchamp-NA-Site/en_US/Login-Show?action=register");
