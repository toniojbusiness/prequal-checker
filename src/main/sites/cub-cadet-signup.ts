import { sfccSignup } from "./families/sfcc";

/** Cub Cadet (MTD, its own accounts), on Salesforce Commerce Cloud: its form also requires a phone. */
export default sfccSignup("cub-cadet-signup", "Cub Cadet", "https://www.cubcadet.com/en_US/login?action=register");
