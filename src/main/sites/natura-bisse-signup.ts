import { sfccSignup } from "./families/sfcc";

/** Natura Bissé, on Salesforce Commerce Cloud's SiteGenesis: its form also asks for a title and a phone; "REGISTER" creates the account. */
export default sfccSignup("natura-bisse-signup", "Natura Bissé", "https://www.naturabisse.com/us/en/account-login?action=register");
