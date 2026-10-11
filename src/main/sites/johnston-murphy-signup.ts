import { sfccSignup } from "./families/sfcc";

/** Johnston & Murphy, on Salesforce Commerce Cloud: its form also requires a mobile number for its Insiders program; "Submit" creates the account. */
export default sfccSignup("johnston-murphy-signup", "Johnston & Murphy", "https://www.johnstonmurphy.com/register");
