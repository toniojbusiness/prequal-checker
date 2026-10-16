import { sfccSignup } from "./families/sfcc";

/** Carolina Shoe (work and outdoor boots), on Salesforce Commerce Cloud: its create form also asks a phone and the email twice. */
export default { ...sfccSignup("carolina-shoe-signup", "Carolina Shoe", "https://www.carolinashoe.com/en/login"), category: "retail-apparel" };
