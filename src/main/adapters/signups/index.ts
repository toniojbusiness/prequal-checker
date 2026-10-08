import type { Adapter } from "../types";
import { anthropologie } from "./anthropologie";
import { forever21 } from "./forever21";
import { freePeople } from "./freePeople";
import { levis } from "./levis";
import { royalCaribbean } from "./royalCaribbean";
import { sephora } from "./sephora";
import { target } from "./target";
import { urbanOutfitters } from "./urbanOutfitters";
import { aeropostale } from "./aeropostale";
import { zumiez } from "./zumiez";
import { americanEagle } from "./americanEagle";
import { abercrombie } from "./abercrombie";
import { hollister } from "./hollister";

/** Site account sign-ups, one file per site (or per brand family sharing one account), one per line. */
export const signups: Adapter[] = [
  sephora,
  royalCaribbean,
  target,
  forever21,
  urbanOutfitters,
  anthropologie,
  freePeople,
  levis,
  aeropostale,
  zumiez,
  americanEagle,
  abercrombie,
  hollister,
];
