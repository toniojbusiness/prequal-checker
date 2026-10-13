import { leave, type SiteQuestion } from "../adapters/questions";
import { bigcommerceSignup } from "./families/bigcommerce";

/** Its optional vehicle box is left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "vehicle", ask: [/\bvehicle\b/], controls: ["text", "select"], answer: () => leave() }];

/** TouchUpDirect (automotive touch-up paint), on BigCommerce. */
export default {
  ...bigcommerceSignup("touchupdirect-signup", "TouchUpDirect", "touchupdirect.com", "https://touchupdirect.com/login.php?action=create_account", QUESTIONS),
  category: "retail-tools",
};
