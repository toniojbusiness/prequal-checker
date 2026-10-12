import { magentoSignup } from "./families/magento";

/** GraphicAudio, on Magento: "Create a Free Account" creates the account, never the form's audiobook offer button. */
export default magentoSignup("graphicaudio-signup", "GraphicAudio", "https://www.graphicaudio.net/customer/account/create/", { submit: /^create a free account$/i });
