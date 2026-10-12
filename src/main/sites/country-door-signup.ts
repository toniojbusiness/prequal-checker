import { sfccSignup } from "./families/sfcc";

/** Country Door (Colony Brands, its own accounts), on Salesforce Commerce Cloud: its form also asks for an address and a phone; its offers box is unticked. */
export default { ...sfccSignup("country-door-signup", "Country Door", "https://www.countrydoor.com/a/create-my-account/"), category: "retail-home" };
