import { sfccSignup } from "./families/sfcc";

/** Barbour, on Salesforce Commerce Cloud: its US store's cookie notice is answered "Reject", its "CREATE ACCOUNT" tab shows the form, which also requires a phone. */
export default sfccSignup("barbour-signup", "Barbour", "https://www.barbour.com/us/login?action=register", {
  cookies: { reject: /^reject$/i },
  tab: { link: /^create account$/i },
});
