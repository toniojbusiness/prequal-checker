import { sfccSignup } from "./families/sfcc";

/** Helzberg Diamonds, on Salesforce Commerce Cloud: its login page's "Create Account" shows the create form (name, phone, email and password twice, and offers and texts boxes, left unticked). */
export default { ...sfccSignup("helzberg-signup", "Helzberg Diamonds", "https://www.helzberg.com/login", { tab: { button: /^create account$/i } }), category: "retail-jewelry" };
