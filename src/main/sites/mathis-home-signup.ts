import { sfccSignup } from "./families/sfcc";

/** Mathis Brothers (Mathis Home), on Salesforce Commerce Cloud: its form also requires a phone and a terms box, which is ticked; its texts box is left unticked; "Sign Up" creates the account. */
export default sfccSignup("mathis-home-signup", "Mathis Home", "https://www.mathishome.com/login?action=register");
