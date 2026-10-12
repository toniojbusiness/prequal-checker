import { aspenwareSignup } from "./families/aspenware";

/** Bridger Bowl's store, on Aspenware with its own Auth0 sign-in (login.bridgerbowl.com), whose create page asks the email and password at once. */
export default aspenwareSignup("bridgerbowl-signup", "Bridger Bowl", "https://store.bridgerbowl.com/login", ["bridgerbowl.com"]);
