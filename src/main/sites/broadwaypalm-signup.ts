import { choice, type SiteQuestion } from "../adapters/questions";
import { audienceviewSignup } from "./families/audienceview";

/** "How did you hear about the theatre?", required, lists only "Website"; its label is tied to nothing, so the list is known by its name. */
const QUESTIONS: SiteQuestion[] = [{ id: "howHeard", ask: [/::marketing::data5\b/], controls: ["select"], answer: () => choice(/^website$/i) }];

/** Broadway Palm Dinner Theatre's (Fort Myers, Florida) box-office account, on AudienceView Unlimited (families/audienceview.ts), with its required "How did you hear about the theatre?" answered "Website". */
export default audienceviewSignup("broadwaypalm-signup", "Broadway Palm Dinner Theatre", "secure.broadwaypalm.com", "broadwaypalm.com", /^continue$/i, QUESTIONS);
