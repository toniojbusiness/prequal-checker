import { sfccSignup } from "./families/sfcc";

/** Deseret Book, on Salesforce Commerce Cloud: its form also requires a phone. */
export default sfccSignup("deseret-book-signup", "Deseret Book", "https://www.deseretbook.com/login/?action=register");
