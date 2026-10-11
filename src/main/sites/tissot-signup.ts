import { sfccSignup } from "./families/sfcc";

/** Tissot, on Salesforce Commerce Cloud: its form adds a required privacy notice box, which is ticked. */
export default sfccSignup("tissot-signup", "Tissot", "https://www.tissotwatches.com/en-us/login?action=register");
