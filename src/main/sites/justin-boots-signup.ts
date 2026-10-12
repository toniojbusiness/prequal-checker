import { sfccSignup } from "./families/sfcc";

/** Justin Boots (Justin Brands, its own accounts), on Salesforce Commerce Cloud: its privacy dialog, over the page, is answered "Reject Non-Essential"; its form also requires a phone. */
export default sfccSignup("justin-boots-signup", "Justin Boots", "https://www.justinboots.com/en/login?action=register", { cookies: { reject: /^reject non-essential$/i, timeoutMs: 8000 } });
