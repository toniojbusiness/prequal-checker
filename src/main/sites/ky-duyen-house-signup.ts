import { check, type SiteQuestion } from "../adapters/questions";
import { magentoSignup } from "./families/magento";

/** Its required "By using this form you agree with the storage and handling of your data by this website." box: ticked. */
const QUESTIONS: SiteQuestion[] = [{ id: "termsAgreement", ask: [/\bagree with the storage and handling of your data\b/], controls: ["checkbox"], answer: () => check() }];

/** Ky Duyen House (Vietnamese cosmetics and beauty products, Fountain Valley, California), on Magento: its form adds a data-storage consent box, which is ticked. */
export default { ...magentoSignup("ky-duyen-house-signup", "Ky Duyen House", "https://www.kyduyenhouse.com/customer/account/create/", { questions: QUESTIONS }), category: "retail-beauty" };
