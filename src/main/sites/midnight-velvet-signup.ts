import { sfccSignup } from "./families/sfcc";

/** Midnight Velvet (Colony Brands, its own accounts), on Salesforce Commerce Cloud: its form also asks for an address and a phone; its offers box is unticked. */
export default { ...sfccSignup("midnight-velvet-signup", "Midnight Velvet", "https://www.midnightvelvet.com/a/create-my-account/"), category: "retail-apparel" };
