import { sfccSignup } from "./families/sfcc";

/** Bugaboo, on Salesforce Commerce Cloud: its cookie banner is answered "Accept only functional", and its news and consumer-panel boxes are left unticked. */
export default sfccSignup("bugaboo-signup", "Bugaboo", "https://www.bugaboo.com/us-en/login/?action=register", { cookies: { reject: /^accept only functional$/i } });
