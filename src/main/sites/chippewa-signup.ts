import { sfccSignup } from "./families/sfcc";

/** Chippewa Boots (Justin Brands, its own accounts), on Salesforce Commerce Cloud: its privacy dialog, over the page, is answered "Reject Non-Essential"; its form also requires a phone. */
export default sfccSignup("chippewa-signup", "Chippewa Boots", "https://www.chippewaboots.com/en/login?action=register", { cookies: { reject: /^reject non-essential$/i, timeoutMs: 8000 } });
