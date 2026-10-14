import { sfccSignup } from "./families/sfcc";

/** Orvis (fly fishing, outdoor clothing and dog gear), on Salesforce Commerce Cloud: its login page's "Create an Account" tab shows the create form (name, phone, email and password twice, with an emails box left unticked). */
export default { ...sfccSignup("orvis-signup", "Orvis", "https://www.orvis.com/login", { tab: { link: /^create an account$/i } }), category: "retail-sports" };
