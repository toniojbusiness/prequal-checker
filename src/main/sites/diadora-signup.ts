import { sfccSignup } from "./families/sfcc";

/** Diadora, on Salesforce Commerce Cloud: its form also requires a gender, a date of birth, a country, a language and two consent choices. */
export default sfccSignup("diadora-signup", "Diadora", "https://www.diadora.com/register");
