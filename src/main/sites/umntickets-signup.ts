import { text, type SiteQuestion } from "../adapters/questions";
import { audienceviewSignup } from "./families/audienceview";

/** Its required "tickets.umn.edu User Name", which the global username wording misses as it starts with the host: the profile's username. */
const QUESTIONS: SiteQuestion[] = [{ id: "username", ask: [/\buser ?name\b/], controls: ["text"], answer: (p) => (p.username ? text(p.username) : null) }];

/** University of Minnesota tickets (the University of Minnesota's box office, Minneapolis): its box-office account, on AudienceView Unlimited (families/audienceview.ts). */
export default audienceviewSignup("umntickets-signup", "University of Minnesota tickets", "tickets.umn.edu", "umn.edu", undefined, QUESTIONS);
