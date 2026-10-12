import { sfccSignup } from "./families/sfcc";

/** Seventh Avenue (Colony Brands, its own accounts), on Salesforce Commerce Cloud: its form also asks for an address and a phone; its offers box is unticked. */
export default { ...sfccSignup("seventh-avenue-signup", "Seventh Avenue", "https://www.seventhavenue.com/a/create-my-account/"), category: "retail-home" };
