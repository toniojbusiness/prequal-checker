import { sfccSignup, TICK_MARKETING_OPT_OUT } from "./families/sfcc";

/** Chloé, on Salesforce Commerce Cloud: its cookie banner is answered "Allow technical cookies", its form asks for a title, and its marketing opt-out box is ticked. */
export default sfccSignup("chloe-signup", "Chloé", "https://www.chloe.com/en-us/login?action=register", {
  cookies: { reject: /^allow technical cookies$/i },
  questions: [TICK_MARKETING_OPT_OUT],
});
