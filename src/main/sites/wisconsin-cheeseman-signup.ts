import { sfccSignup } from "./families/sfcc";

/** Wisconsin Cheeseman (Colony Brands, its own accounts), on Salesforce Commerce Cloud: its form also asks for an address and a phone; its offers box is unticked. */
export default { ...sfccSignup("wisconsin-cheeseman-signup", "Wisconsin Cheeseman", "https://www.wisconsincheeseman.com/a/create-my-account/"), category: "retail-food" };
