import { sfccSignup } from "./families/sfcc";

/** Bassett Furniture, on Salesforce Commerce Cloud: its form also requires a phone. */
export default sfccSignup("bassett-signup", "Bassett Furniture", "https://www.bassettfurniture.com/login?action=register");
