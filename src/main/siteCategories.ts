import { type Category, deriveCategory } from "../shared/categories";
import type { Adapter } from "./adapters/types";

/**
 * The categories of sites whose names don't say what they sell ("1st Phorm", "Aer"), by site id.
 * A site added later needs no entry here: its file's `category`, or else its name and domain
 * (deriveCategory), says it. An id here whose site was removed is never read.
 */
const KNOWN: Partial<Record<Category, string[]>> = {
  "retail-apparel": [
    "abercrombie-signup", "aer-signup", "aeropostale-signup", "ag-jeans-signup", "akira-signup", "allbirds-signup", "american-eagle-signup",
    "arena-signup", "asics-signup", "asos-signup", "ba-sh-signup", "birkenstock-signup", "bogs-signup", "brooksrunning-signup", "buckle-signup",
    "calvin-klein-signup", "cat-footwear-signup", "chaco-signup", "champion-signup", "charles-tyrwhitt-signup", "chicos-signup", "clarks-signup",
    "converse-signup", "crocs-signup", "dsw-signup", "duluthtrading-signup", "express-signup", "fanatics-signup", "florsheim-signup",
    "forever21-signup", "garnethill-signup", "shopgeigers-signup", "grailed-signup", "hm-signup", "hollister-signup", "hytest-signup",
    "jcrew-signup", "johnny-was-signup", "johnston-murphy-signup", "journeys-signup", "kuhl-signup", "lacoste-signup", "lacrosse-signup",
    "landsend-signup", "levis-signup", "lids-signup", "longchamp-signup", "madewell-signup", "marni-signup", "merrell-signup",
    "minnetonka-signup", "new-balance-signup", "nike-signup", "puma-signup", "rallyhouse-signup", "red-kap-signup", "red-wing-signup",
    "reebok-signup", "revolve-signup", "rothys-signup", "sas-shoes-signup", "saucony-signup", "skechers-signup", "soma-signup",
    "stacyadams-signup", "teva-signup", "toddshelton-signup", "tommy-hilfiger-signup", "tory-burch-signup", "ugg-signup",
    "under-armour-signup", "whbm-signup", "wolverine-signup", "wrangler-signup", "zaful-signup",
  ],
  "retail-beauty": [
    "bennye-signup", "colourpop-signup", "elfcosmetics-signup", "fentybeauty-signup", "glossier-signup", "lush-signup", "malin-goetz-signup",
    "morphe-signup", "rarebeauty-signup", "sephora-signup", "stylekorean-signup", "tartecosmetics-signup",
  ],
  "retail-jewelry": [
    "borsheims-signup", "charles-colvard-signup", "chrome-hearts-signup", "david-yurman-signup", "diamondere-signup", "fossil-signup",
    "girard-perregaux-signup", "kendrascott-signup", "robbins-brothers-signup", "swarovski-signup", "swisslink-signup", "titoni-signup",
  ],
  "retail-home": [
    "aeropress-signup", "affordableblinds-signup", "americanfreight-signup", "ballarddesigns-signup", "bissell-signup", "boll-and-branch-signup",
    "brooklinen-signup", "calphalon-signup", "crate-and-barrel-signup", "cub-cadet-signup", "cutco-signup", "destinationlighting-signup",
    "dormco-signup", "dyson-signup", "flooranddecor-signup", "frontgate-signup", "furniturerow-signup", "grandinroad-signup",
    "hamiltonbeach-signup", "havertys-signup", "home-depot-signup", "hoover-signup", "ikea-signup", "irobot-signup", "kirklands-signup",
    "la-z-boy-signup", "livingspaces-signup", "lowes-signup", "mathis-home-signup", "matouk-signup", "mattressdepotusa-signup",
    "menards-signup", "onekingslane-signup", "organizedliving-signup", "parachute-signup", "paramount-sew-vac-signup",
    "raymourflanigan-signup", "roomstogo-signup", "sharkninja-signup", "star-furniture-signup", "starkbros-signup", "surlatable-signup",
    "theshadestore-signup", "tilebar-signup", "troy-bilt-signup", "windandweather-signup", "worldmarket-signup", "worx-signup",
    "yankeecandle-signup",
  ],
  "retail-electronics": [
    "anker-signup", "best-buy-signup", "bose-signup", "crutchfield-signup", "dell-signup", "hp-signup", "lenovo-signup", "logitech-signup",
    "newegg-signup", "om-system-signup", "originpc-signup", "precision-camera-signup", "radioshack-signup", "samsung-signup", "sonos-signup",
    "viewsonic-signup",
  ],
  "retail-sports": [
    "1st-phorm-signup", "2nd-swing-signup", "chaval-signup", "cleveland-golf-signup", "discgolfcenter-signup", "discraft-signup",
    "infinitediscs-signup", "k2snow-signup", "motosport-signup", "north-40-signup", "pga-tour-superstore-signup", "pickleballgalaxy-signup",
    "rab-signup", "rei-signup", "sharkwheel-signup", "specialized-signup", "tackledirect-signup", "terratrike-signup", "tgw-signup",
    "universalcycles-signup",
  ],
  "retail-food": ["heb-signup", "newenglandcoffee-signup", "wine-com-signup", "winn-dixie-signup", "zabars-signup"],
  "retail-kids": ["bugaboo-signup", "jojomamanbebe-signup"],
  "retail-hobbies": [
    "ableton-signup", "acousticsounds-signup", "annies-attic-signup", "bluestockingbooks-signup", "brook-mays-signup", "cokesbury-signup",
    "coolstuffinc-signup", "dacardworld-signup", "danbury-mint-signup", "jerrys-artarama-signup", "michaels-signup", "midtowncomics-signup",
    "oldies-signup", "starcitygames-signup", "stewmac-signup", "sweetwater-signup", "thriftbooks-signup",
  ],
  "retail-tools": [
    "advanceautoparts-signup", "clearvuecyclones-signup", "discounttire-signup", "ifa-signup", "rockler-signup", "tirerack-signup",
    "tractorsupply-signup", "weathertech-signup", "woodcraft-signup",
  ],
  "retail-print": [
    "ataglance-signup", "buildasign-signup", "ld-products-signup", "mixbook-signup", "mpix-signup", "overnightprints-signup",
    "pictureframes-signup", "printique-signup", "staples-signup", "stickermule-signup",
  ],
  "retail-general": [
    "belk-signup", "bloomingdales-signup", "costco-signup", "dillards-signup", "etsy-signup", "hsn-signup", "jcpenney-signup",
    "oceanstatejoblot-signup", "overstock-signup", "qvc-signup", "storenvy-signup", "target-signup", "thepaperstore-signup", "zulily-signup",
  ],
  dining: [
    "blackbeardiner-signup", "dickeys-signup", "nothing-bundt-cakes-signup", "papamurphys-signup", "starbucks-signup", "wabagrill-signup",
    "yogurtland-signup",
  ],
  travel: [
    "aa-signup", "alaska-signup", "amtrak-signup", "avis-signup", "azamara-signup", "booking-signup", "carnival-signup",
    "celebrity-cruises-signup", "cheaptickets-signup", "costa-signup", "cunard-signup", "delta-signup", "expedia-signup", "flyfrontier-signup",
    "hilton-signup", "holland-america-signup", "hyatt-signup", "ihg-signup", "jetblue-signup", "kayak-signup", "marriott-signup",
    "msc-cruises-signup", "norwegian-cruise-line-signup", "oceania-signup", "omnihotels-signup", "orbitz-signup", "princess-signup",
    "regent-signup", "royal-caribbean-signup", "seabourn-signup", "silversea-signup", "sonesta-signup", "southwest-signup",
    "travelocity-signup", "trivago-signup", "united-signup", "vacations-to-go-signup", "vikingcruises-signup", "virgin-voyages-signup",
    "windstarcruises-signup",
  ],
  entertainment: [
    "bettycrocker-signup", "busch-gardens-signup", "caesars-signup", "cinemark-signup", "disney-signup", "eventbrite-signup",
    "fandango-signup", "genius-signup", "hardrock-unity-signup", "mgmresorts-signup", "stubhub-signup", "tasteofhome-signup",
    "universal-hollywood-signup", "universal-orlando-signup", "venetianlasvegas-signup", "vividseats-signup", "weather-signup", "wnyc-signup",
  ],
  pharmacy: ["rite-aid-signup", "walgreens-signup"],
  fitness: ["zwift-signup"],
  pets: ["bulk-reef-supply-signup", "chewy-signup", "petfoodexpress-signup", "petsmart-signup", "smartpak-signup"],
  education: ["teacherspayteachers-signup"],
  services: ["meineke-signup", "thumbtack-signup"],
};

const KNOWN_BY_ID = new Map(Object.entries(KNOWN).flatMap(([category, ids]) => ids.map((id) => [id, category as Category])));

/** Every site id KNOWN lists more than once, for the tests: each has one category. */
export function knownTwice(): string[] {
  const ids = Object.values(KNOWN).flat();
  return [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
}

/**
 * A site's category: its file's own `category`, else its entry in KNOWN, else finance for a
 * prequalification or a hard-pull credit application (a store card's too), else what its name and
 * start page's domain say (deriveCategory).
 */
export function siteCategory(adapter: Pick<Adapter, "id" | "name" | "kind" | "category">, domain: string): Category {
  const credit = (adapter.kind ?? "prequal") === "prequal" || adapter.kind === "hardpull";
  return adapter.category ?? KNOWN_BY_ID.get(adapter.id) ?? (credit ? "finance" : deriveCategory(adapter.name, domain));
}
