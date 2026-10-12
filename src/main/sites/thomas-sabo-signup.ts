import { sfccSignup } from "./families/sfcc";

/**
 * THOMAS SABO, on Salesforce Commerce Cloud: its register page; its create button shows its raw
 * resource key, "BUTTON.CREATEACCOUNT.REGISTRATION". Its cookie banner is answered "decline".
 */
export default sfccSignup("thomas-sabo-signup", "THOMAS SABO", "https://www.thomassabo.com/on/demandware.store/Sites-TS_US-Site/en_US/Login-Show?action=register", {
  cookies: { reject: /^decline$/i },
  submit: /^button\.createaccount\.registration$/i,
});
