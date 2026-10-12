import { sfccSignup } from "./families/sfcc";

/** Dr. Leonard's (Colony Brands, its own accounts), on Salesforce Commerce Cloud: its form also asks for an address and a phone; its offers box is unticked. */
export default { ...sfccSignup("drleonards-signup", "Dr. Leonard's", "https://www.drleonards.com/a/create-my-account/") };
