import { sfccSignup } from "./families/sfcc";

/** BrylaneHome (FullBeauty Brands), on Salesforce Commerce Cloud: its register page's "CREATE ACCOUNT" shows the create form beside the sign-in one; its cookie banner is answered "Reject unnecessary cookies", its offers box is unticked and its rewards box left as it is. */
export default { ...sfccSignup("brylanehome-signup", "BrylaneHome", "https://www.brylanehome.com/register", {
  cookies: { reject: /^reject unnecessary cookies$/i },
  tab: { button: /^create account$/i },
}), category: "retail-home" };
