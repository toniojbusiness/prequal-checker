import { leave, type SiteQuestion } from "../adapters/questions";
import { magentoSignup } from "./families/magento";

/** Its optional company is left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "company", ask: [/^company\b/], controls: ["text"], answer: () => leave() }];

/** FeatherSnap (smart bird feeders), on Magento: its form adds the street address, city, state, ZIP and phone. */
export default { ...magentoSignup("feathersnapcam-signup", "FeatherSnap", "https://www.feathersnapcam.com/customer/account/create/", { questions: QUESTIONS }), category: "retail-home" };
