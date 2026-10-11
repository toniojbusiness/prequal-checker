import { sfccSignup } from "./families/sfcc";

/** Christy Sports, on Salesforce Commerce Cloud: its form also requires a phone, and its email and text boxes are left as they are. */
export default sfccSignup("christy-sports-signup", "Christy Sports", "https://www.christysports.com/login?action=register");
