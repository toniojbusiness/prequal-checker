import { leave, type SiteQuestion } from "../adapters/questions";
import { magentoSignup } from "./families/magento";

/** Its branch-of-service and conflict lists, left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "service", ask: [/\bbranch\b|\bconflict\b|\bservice\b/], controls: ["select"], answer: () => leave() }];

/** Medals of America (military medals and displays), on Magento without reCAPTCHA: its newsletter and remote-assistance boxes are left unticked. */
export default { ...magentoSignup("medalsofamerica-signup", "Medals of America", "https://www.medalsofamerica.com/customer/account/create/", { questions: QUESTIONS }), category: "retail-general" };
