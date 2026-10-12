import { leave } from "../adapters/questions";
import { magentoSignup } from "./families/magento";

/** Brook Mays and H&H Music, on Magento: its optional "SMS Phone Number" is left empty. */
export default magentoSignup("brook-mays-signup", "Brook Mays", "https://www.brookmays.com/customer/account/create/", { questions: [{ id: "smsPhone", ask: [/\bmp_sms_telephone\b/], controls: ["text"], answer: () => leave() }] });
