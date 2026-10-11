import { sfccSignup, TICK_MARKETING_OPT_OUT } from "./families/sfcc";

/** Charles Tyrwhitt, on Salesforce Commerce Cloud's SiteGenesis: its form asks for a title, and its third-party mail opt-out box is ticked. */
export default sfccSignup("charles-tyrwhitt-signup", "Charles Tyrwhitt", "https://www.charlestyrwhitt.com/us/register", { questions: [TICK_MARKETING_OPT_OUT] });
