import { check, type SiteQuestion } from "../adapters/questions";
import { magentoSignup } from "./families/magento";

/** Its required data-use box ("I agree Traxxas may collect, use, and/or disclose ..."), which no global question reads as terms: ticked. */
const QUESTIONS: SiteQuestion[] = [{ id: "termsAgreement", ask: [/\bi agree traxxas may collect\b/], controls: ["checkbox"], answer: () => check() }];

/**
 * Traxxas (radio-controlled cars and trucks), its official US store on Magento: its form adds a
 * phone (no code is texted), the address and two required boxes, its data-use and terms boxes,
 * which are ticked. It emails a link that confirms the account.
 */
export default { ...magentoSignup("traxxas-signup", "Traxxas", "https://traxxas.com/customer/account/create/", { questions: QUESTIONS, confirmLink: true }), category: "retail-hobbies" };
