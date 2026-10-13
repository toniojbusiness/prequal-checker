import { leave, type SiteQuestion } from "../adapters/questions";
import { bigcommerceSignup } from "./families/bigcommerce";

/** Its optional vehicle year and model and its "how did you hear" lists are left empty. */
const QUESTIONS: SiteQuestion[] = [
  { id: "vehicle", ask: [/\bvehicle\b/, /^(year|model)\b/], controls: ["text", "select"], answer: () => leave() },
  { id: "heardFrom", ask: [/\bhow did you hear\b/, /\bhear about\b/], controls: ["text", "select"], answer: () => leave() },
];

/** Steeda (Ford Mustang performance parts), on BigCommerce: its form also requires a phone. */
export default {
  ...bigcommerceSignup("steeda-signup", "Steeda", "steeda.com", "https://www.steeda.com/login.php?action=create_account", QUESTIONS),
  category: "retail-tools",
};
