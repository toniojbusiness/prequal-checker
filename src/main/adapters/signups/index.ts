import type { Adapter } from "../types";
import { royalCaribbean } from "./royalCaribbean";
import { sephora } from "./sephora";
import { target } from "./target";
import { ultaBeauty } from "./ultaBeauty";
import { sallyBeauty } from "./sallyBeauty";
import { ikea } from "./ikea";
import { wayfair } from "./wayfair";
import { overstock } from "./overstock";
import { ashleyFurniture } from "./ashleyFurniture";

/** Site account sign-ups, one file per site (or per brand family sharing one account), one per line. */
export const signups: Adapter[] = [
  sephora,
  royalCaribbean,
  target,
  ultaBeauty,
  sallyBeauty,
  ikea,
  wayfair,
  overstock,
  ashleyFurniture,
];
