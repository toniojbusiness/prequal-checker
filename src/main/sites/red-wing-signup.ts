import { sfccSignup } from "./families/sfcc";

/** Red Wing Shoes, on Salesforce Commerce Cloud: its form also requires a phone. */
export default sfccSignup("red-wing-signup", "Red Wing", "https://www.redwingshoes.com/login?action=register");
