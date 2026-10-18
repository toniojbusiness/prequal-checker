import { bigcommerceSignup } from "./families/bigcommerce";

/** On Track & Field (track and field equipment, Simi Valley, California), on BigCommerce: its form adds a required privacy and terms consent box, which is ticked, and a phone (no code is texted). */
export default { ...bigcommerceSignup("on-track-and-field-signup", "On Track & Field", "ontrackandfield.com"), category: "retail-sports" };
