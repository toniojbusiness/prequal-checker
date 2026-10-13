import { leave, type SiteQuestion } from "../adapters/questions";
import { bigcommerceSignup } from "./families/bigcommerce";

/** Its optional RV year, make and model are left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "rvDetails", ask: [/^rv (year|make|model)\b/], controls: ["text", "select"], answer: () => leave() }];

/** RecPro (RV furniture and parts), on BigCommerce: its form also requires a phone. */
export default { ...bigcommerceSignup("recpro-signup", "RecPro", "recpro.com", "https://recpro.com/login.php?action=create_account", QUESTIONS), category: "retail-tools" };
