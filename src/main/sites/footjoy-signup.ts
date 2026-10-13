import { sfccSignup } from "./families/sfcc";

/** FootJoy (golf shoes and apparel), on Salesforce Commerce Cloud: its login page's "Register" shows the create form (email and password, each twice, and an email-list box). */
export default { ...sfccSignup("footjoy-signup", "FootJoy", "https://www.footjoy.com/register", { tab: { button: /^register$/i } }), category: "retail-sports" };
