import { magentoSignup } from "./families/magento";

/** Vintage Parts (OEM parts for cars, trucks, motorcycles, boats and equipment), on Magento without its reCAPTCHA module, set to confirm accounts by an emailed link. */
export default { ...magentoSignup("vpartsinc-signup", "Vintage Parts", "https://www.vpartsinc.com/customer/account/create/", { confirmLink: true }), category: "retail-tools" };
