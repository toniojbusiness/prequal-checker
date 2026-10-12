import { sfccSignup } from "./families/sfcc";

/** The Swiss Colony (Colony Brands, its own accounts), on Salesforce Commerce Cloud: its form also asks for an address and a phone; its offers box is unticked. */
export default { ...sfccSignup("swiss-colony-signup", "The Swiss Colony", "https://www.swisscolony.com/a/create-my-account/"), category: "retail-food" };
