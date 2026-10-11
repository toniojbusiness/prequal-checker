import { sfccSignup } from "./families/sfcc";

/** Babolat, on Salesforce Commerce Cloud: its form also requires a date of birth, a phone and a privacy box, which is ticked. */
export default sfccSignup("babolat-signup", "Babolat", "https://www.babolat.com/us/login?action=register");
