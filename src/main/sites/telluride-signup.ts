import { aspenwareSignup } from "./families/aspenware";

/** Telluride Ski Resort's store, on Aspenware with its own Aspenware Identity sign-in (login.tellurideskiresort.com). */
export default aspenwareSignup("telluride-signup", "Telluride Ski Resort", "https://shop.tellurideskiresort.com/login", ["tellurideskiresort.com"], { identity: true });
