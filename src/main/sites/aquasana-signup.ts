import { sfccSignup } from "./families/sfcc";

/** Aquasana, on Salesforce Commerce Cloud: its create form is named dwfrm_registration, and its required account creation agreement is ticked. */
export default sfccSignup("aquasana-signup", "Aquasana", "https://www.aquasana.com/sign-in", { form: 'form[name="dwfrm_registration"]' });
