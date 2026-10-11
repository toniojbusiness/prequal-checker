import { sfccSignup, TICK_MARKETING_OPT_OUT } from "./families/sfcc";

/** Montblanc, on Salesforce Commerce Cloud: its form asks for a title and offers a marketing opt-out box, which is ticked. */
export default sfccSignup("montblanc-signup", "Montblanc", "https://www.montblanc.com/en-us/login?action=register", { questions: [TICK_MARKETING_OPT_OUT] });
