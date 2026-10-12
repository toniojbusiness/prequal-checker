import { sfccSignup } from "./families/sfcc";

/** Barbour, on Salesforce Commerce Cloud: its US store, whose form also requires a phone. */
export default sfccSignup("barbour-signup", "Barbour", "https://www.barbour.com/us/login?action=register");
