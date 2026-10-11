import { sfccSignup } from "./families/sfcc";

/** Mechanix Wear (work gloves), on Salesforce Commerce Cloud: its form also requires a phone. */
export default sfccSignup("mechanix-signup", "Mechanix Wear", "https://www.mechanix.com/us-en/login/?action=register");
