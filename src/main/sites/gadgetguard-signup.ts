import { leave, type SiteQuestion } from "../adapters/questions";
import { magentoSignup } from "./families/magento";

/** Its optional phone, beside an SMS-updates box, and that box are left empty, so no texts are signed up for. */
const QUESTIONS: SiteQuestion[] = [
  { id: "phone", ask: [/^phone number\b/, /\btelephone\b/], controls: ["text"], answer: () => leave() },
  { id: "smsUpdates", ask: [/\bsms\b/, /\btext (message|updates)/], controls: ["checkbox"], answer: () => leave() },
];

/** Gadget Guard (screen protectors and cases), on Magento. */
export default { ...magentoSignup("gadgetguard-signup", "Gadget Guard", "https://www.gadgetguard.com/customer/account/create/", { questions: QUESTIONS }), category: "retail-electronics" };
