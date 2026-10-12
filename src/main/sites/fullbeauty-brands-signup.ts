import { sfccSignup } from "./families/sfcc";

/**
 * FullBeauty Brands' stores, one account across them all (a second store's create form answers
 * "Email Already Taken."), on Salesforce Commerce Cloud: Avenue's register page's "CREATE ACCOUNT"
 * shows the create form beside the sign-in one. Its cookie banner is answered "Reject unnecessary
 * cookies", its offers box is unticked and its rewards box left as it is.
 */
export default { ...sfccSignup("fullbeauty-brands-signup", "FullBeauty Brands (Avenue, Catherines, FullBeauty, Jessica London, KingSize, OneStopPlus, Roaman's, Swimsuits For All, Woman Within, BrylaneHome)", "https://www.avenue.com/register", {
  cookies: { reject: /^reject unnecessary cookies$/i },
  tab: { button: /^create account$/i },
  existingAccount: /\b(email already taken|already (in use|registered|exists?))\b/i,
}), category: "retail-apparel" };
