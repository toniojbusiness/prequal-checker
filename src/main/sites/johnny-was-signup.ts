import { sfccSignup } from "./families/sfcc";

/** Johnny Was, on Salesforce Commerce Cloud: its form also requires a phone and a ZIP code, and "Submit" creates the account. */
export default sfccSignup("johnny-was-signup", "Johnny Was", "https://www.johnnywas.com/register");
