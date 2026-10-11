import { sfccSignup } from "./families/sfcc";

/** Marni, on Salesforce Commerce Cloud: its form also requires a phone, a birth date and a gender; "Sign up" creates the account. */
export default sfccSignup("marni-signup", "Marni", "https://www.marni.com/en-us/signup?action=register");
