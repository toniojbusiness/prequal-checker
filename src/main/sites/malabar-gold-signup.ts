import { leave, uncheck, type SiteQuestion } from "../adapters/questions";
import { magentoSignup } from "./families/magento";

/** Its salutation and optional mobile, left as they are, and its "already have an account" box, left unticked. */
const QUESTIONS: SiteQuestion[] = [
  { id: "salutation", ask: [/\bsalutation\b/i, /^title$/i], controls: ["select", "radio"], answer: () => leave() },
  { id: "mobile", ask: [/\bmobile\b/i], controls: ["text"], answer: () => leave() },
  { id: "alreadyAccount", ask: [/\balready (have|had) an account\b/i, /\balready_acc\b/i], controls: ["checkbox"], answer: () => uncheck() },
];

/** Malabar Gold & Diamonds' US store (gold and diamond jewelry), on Magento: its create button reads "Register To Continue". */
export default {
  ...magentoSignup("malabar-gold-signup", "Malabar Gold & Diamonds", "https://www.malabargoldanddiamonds.com/us/customer/account/create/", {
    submit: /^register to continue$/i,
    questions: QUESTIONS,
  }),
  category: "retail-jewelry",
};
