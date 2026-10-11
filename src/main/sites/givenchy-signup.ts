import { sfccSignup } from "./families/sfcc";

/** Givenchy, on Salesforce Commerce Cloud's SiteGenesis: its form asks for a title, a country and its contact choices, left as they are. */
export default sfccSignup("givenchy-signup", "Givenchy", "https://www.givenchy.com/us/en-US/register");
