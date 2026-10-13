import { uncheck, type SiteQuestion } from "../adapters/questions";
import { magentoSignup } from "./families/magento";

/** Its "Sign Up for PRO+" (a trade program) and "Do you own or represent a horticultural business?" boxes are left unticked. */
const QUESTIONS: SiteQuestion[] = [
  { id: "proPlus", ask: [/\bpro\+/, /\bsign up for pro\b/], controls: ["checkbox"], answer: () => uncheck() },
  { id: "horticulturalBusiness", ask: [/\bhorticultural business\b/], controls: ["checkbox"], answer: () => uncheck() },
];

/** A.M. Leonard (horticultural tools), on Magento. */
export default { ...magentoSignup("amleo-signup", "A.M. Leonard", "https://www.amleo.com/customer/account/create/", { questions: QUESTIONS }), category: "retail-tools" };
