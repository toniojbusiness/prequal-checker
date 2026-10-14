import { magentoSignup } from "./families/magento";

/** Aquarium Specialty (aquarium and fish supplies, Columbia, South Carolina), on Magento without its reCAPTCHA module. */
export default { ...magentoSignup("aquariumspecialty-signup", "Aquarium Specialty", "https://www.aquariumspecialty.com/customer/account/create/"), category: "pets" };
