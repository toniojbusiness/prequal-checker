import { choice, type SiteQuestion } from "../adapters/questions";
import { bigcommerceSignup } from "./families/bigcommerce";

/** Its required "how did you hear about us" list, answered with a search engine, as any sensible answer will do. */
const QUESTIONS: SiteQuestion[] = [{ id: "heardFrom", ask: [/\bhear about\b|\bhow did you hear\b|\bsource\b/], controls: ["select"], answer: () => choice(/google|search|internet|web|other/i) }];

/** TheraSpecs (light-sensitivity glasses), on BigCommerce. */
export default { ...bigcommerceSignup("theraspecs-signup", "TheraSpecs", "theraspecs.com", "https://www.theraspecs.com/login.php?action=create_account", QUESTIONS), category: "retail-apparel" };
