import { sfccSignup } from "./families/sfcc";

/** GANNI (fashion), on Salesforce Commerce Cloud: its login page's "Create account" opens the registration form (name, an optional birthday, email and password twice, a required privacy box, ticked, and a newsletter box, left unticked). */
export default { ...sfccSignup("ganni-signup", "GANNI", "https://www.ganni.com/us/login", { tab: { link: /^create account$/i } }), category: "retail-apparel" };
