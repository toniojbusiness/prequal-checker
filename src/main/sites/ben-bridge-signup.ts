import { sfccSignup } from "./families/sfcc";

/** Ben Bridge Jeweler, on Salesforce Commerce Cloud: its form also requires a phone; "Create Account With Apple" is never clicked. */
export default sfccSignup("ben-bridge-signup", "Ben Bridge Jeweler", "https://www.benbridge.com/login?action=register");
