import { sfccSignup } from "./families/sfcc";

/** Design Within Reach, on Salesforce Commerce Cloud: its OneTrust cookie notice is closed (it offers only Close), and its sign-in page's "Create Account" tab shows the create form; its offers box is unticked. */
export default { ...sfccSignup("design-within-reach-signup", "Design Within Reach", "https://www.dwr.com/loginshow", {
  cookies: { reject: /^close$/i },
  tab: { button: /^create account$/i },
}), category: "retail-home" };
