import { sfccSignup } from "./families/sfcc";

/** UNOde50 (handmade jewelry), on Salesforce Commerce Cloud: its login page's "Create Account" link shows the create form (name, birth date, email, password twice and a gender choice, with an optional phone left empty, the Mundo Uno box left unticked and a required privacy box ticked). */
export default { ...sfccSignup("unode50-signup", "UNOde50 US", "https://www.unode50.com/us/en_US/login", { tab: { link: /^create account$/i } }), category: "retail-jewelry" };
