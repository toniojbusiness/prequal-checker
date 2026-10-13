import { sfccSignup } from "./families/sfcc";

/** Hanna Andersson (baby and kids' clothing), on Salesforce Commerce Cloud: its register page asks the name, email, password and ZIP, with a terms box (ticked) and an emails box (left unticked); its button reads "Apply". */
export default { ...sfccSignup("hannaandersson-signup", "Hanna Andersson", "https://www.hannaandersson.com/register", { submit: /^apply$/i }), category: "retail-kids" };
