import { choice } from "../adapters/questions";
import { sfccSignup } from "./families/sfcc";

/**
 * Natura Bissé, on Salesforce Commerce Cloud's SiteGenesis: its login page's "REGISTER" opens the
 * registration form, which also asks for a title and a phone, with its required dialling code
 * ("Prefix *"), +(1) for a US number; "REGISTER" there creates the
 * account. The footer's newsletter form has its own required privacy box, never ticked. Its
 * cookie banner is answered "REJECT OPTIONALS".
 */
export default sfccSignup("natura-bisse-signup", "Natura Bissé", "https://www.naturabisse.com/us/en/account-login?action=register", {
  cookies: { reject: /^reject optionals$/i },
  tab: { button: /^register$/i },
  questions: [{ id: "phoneCountryCode", ask: [/^prefix\b/], controls: ["select"], answer: () => choice(/^\+\(1\)$/) }],
});
