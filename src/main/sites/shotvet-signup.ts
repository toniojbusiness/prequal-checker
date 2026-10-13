import { bigcommerceSignup } from "./families/bigcommerce";

/** ShotVet (pet vaccine packages at partner clinics), on BigCommerce. */
export default { ...bigcommerceSignup("shotvet-signup", "ShotVet", "shotvet.com", "https://www.shotvet.com/login.php?action=create_account"), category: "retail-general" };
