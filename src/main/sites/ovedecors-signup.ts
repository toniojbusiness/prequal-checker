import { magentoSignup } from "./families/magento";

/** OVE Decors (bathroom vanities, fixtures and lighting), on Magento without its reCAPTCHA module: its create form posts under its /en/ store path. */
export default { ...magentoSignup("ovedecors-signup", "OVE Decors", "https://www.ovedecors.com/customer/account/create/"), category: "retail-home" };
