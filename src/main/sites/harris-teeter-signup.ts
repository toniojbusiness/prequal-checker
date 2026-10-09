import { krogerSignup } from "./families/kroger";

// Harris Teeter signs in on Kroger's login.kroger.com too, but with a sign-up journey of its own
// (eight steps to Kroger's six): kept apart until a run shows whether a Kroger account is
// already a Harris Teeter one, which would end that run at "existing-account".
export default krogerSignup("harris-teeter-signup", "Harris Teeter", "harristeeter.com");
