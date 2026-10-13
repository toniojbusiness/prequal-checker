import { bigcommerceSignup } from "./families/bigcommerce";

/** Esslinger & Co. (watchmaking and jewelry supplies), on BigCommerce: its form also requires a phone. */
export default { ...bigcommerceSignup("esslinger-signup", "Esslinger & Co.", "esslinger.com"), category: "retail-hobbies" };
