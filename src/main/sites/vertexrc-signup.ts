import { magentoSignup } from "./families/magento";

/** Vertex RC USA (RC drift cars and parts, San Diego), on Magento without its reCAPTCHA module. */
export default { ...magentoSignup("vertexrc-signup", "Vertex RC USA", "https://www.vertexrc-usa.com/customer/account/create/"), category: "retail-hobbies" };
