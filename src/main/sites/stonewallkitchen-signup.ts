import { sfccSignup } from "./families/sfcc";

/** Stonewall Kitchen (specialty foods), on Salesforce Commerce Cloud: its login page's "Create account" link shows the create form (name, phone, email and password twice, and optional birthday lists). */
export default { ...sfccSignup("stonewallkitchen-signup", "Stonewall Kitchen", "https://www.stonewallkitchen.com/login", { tab: { link: /^create( an)? account$/i } }), category: "retail-food" };
