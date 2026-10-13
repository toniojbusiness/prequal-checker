import { sfccSignup } from "./families/sfcc";

/** ELOQUII, on Salesforce Commerce Cloud: its register page's "Create Account" shows the create form beside the sign-in one; its cookie banner is answered "Reject Unnecessary Cookies", and its rewards and email boxes are left as they are. */
export default { ...sfccSignup("eloquii-signup", "ELOQUII", "https://www.eloquii.com/register", {
  cookies: { reject: /^reject unnecessary cookies$/i },
  tab: { button: /^create account$/i },
}), category: "retail-apparel" };
