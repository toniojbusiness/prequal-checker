import { sfccSignup, TICK_MARKETING_OPT_OUT } from "./families/sfcc";

/** Chloé, on Salesforce Commerce Cloud: its form asks for a title and offers a marketing opt-out box, which is ticked. */
export default sfccSignup("chloe-signup", "Chloé", "https://www.chloe.com/en-us/login?action=register", { questions: [TICK_MARKETING_OPT_OUT] });
