import { mark } from "./i18n";

/**
 * What kind of business a site is, for the site list's groups and filter and the overview's
 * table: retail by what it sells, then dining, travel, health care and the rest, and finance for
 * the prequalifications. A site's file may name its own (BaseAdapter.category); otherwise it is
 * derived (src/main/siteCategories.ts), so a new site file needs no other edit.
 */
export type Category =
  | "retail-apparel" | "retail-beauty" | "retail-jewelry" | "retail-home" | "retail-electronics" | "retail-sports"
  | "retail-food" | "retail-kids" | "retail-hobbies" | "retail-tools" | "retail-print" | "retail-general"
  | "dining" | "travel" | "entertainment" | "health" | "dental" | "vision" | "pharmacy" | "fitness" | "pets"
  | "education" | "services" | "finance";

/** Each category's name, and the group the list's filter puts it under ("Retail"), in the order every list shows them: in English, shown with tr(). */
export const CATEGORIES: Record<Category, { name: string; group: string }> = {
  "retail-apparel": { name: mark("Clothing and shoes"), group: mark("Retail") },
  "retail-beauty": { name: mark("Beauty"), group: mark("Retail") },
  "retail-jewelry": { name: mark("Jewelry and watches"), group: mark("Retail") },
  "retail-home": { name: mark("Home and garden"), group: mark("Retail") },
  "retail-electronics": { name: mark("Electronics"), group: mark("Retail") },
  "retail-sports": { name: mark("Sports and outdoors"), group: mark("Retail") },
  "retail-food": { name: mark("Food and grocery"), group: mark("Retail") },
  "retail-kids": { name: mark("Baby and kids"), group: mark("Retail") },
  "retail-hobbies": { name: mark("Hobbies, music and books"), group: mark("Retail") },
  "retail-tools": { name: mark("Tools, auto and farm"), group: mark("Retail") },
  "retail-print": { name: mark("Office, print and photo"), group: mark("Retail") },
  "retail-general": { name: mark("Stores and marketplaces"), group: mark("Retail") },
  dining: { name: mark("Dining"), group: mark("Dining") },
  travel: { name: mark("Travel"), group: mark("Travel") },
  entertainment: { name: mark("Entertainment and media"), group: mark("Entertainment") },
  health: { name: mark("Health care"), group: mark("Health") },
  dental: { name: mark("Dental"), group: mark("Health") },
  vision: { name: mark("Vision"), group: mark("Health") },
  pharmacy: { name: mark("Pharmacy"), group: mark("Health") },
  fitness: { name: mark("Fitness"), group: mark("Fitness") },
  pets: { name: mark("Pets"), group: mark("Pets") },
  education: { name: mark("Education"), group: mark("Education") },
  services: { name: mark("Services"), group: mark("Services") },
  finance: { name: mark("Finance"), group: mark("Finance") },
};

export const CATEGORY_ORDER = Object.keys(CATEGORIES) as Category[];

export function isCategory(value: unknown): value is Category {
  return typeof value === "string" && Object.hasOwn(CATEGORIES, value);
}

/**
 * Words in a site's name or domain that say its category, checked in this order: health care
 * and pets before retail, so "Smile Direct Shop" is dental and "Banfield Pet Hospital" pets, and
 * the retail kinds last. Whole words only, so "Cat Footwear" is never pets nor "Lenovo" vision.
 */
const WORDS: Array<[Category, RegExp]> = [
  ["dental", /\b(dental|dentists?|dentistry|orthodont\w*|smiles?|teeth|tooth)\b/],
  ["vision", /\b(vision|eye|eyes|eyecare|eyewear|optical|optometr\w*|optician|glasses|contacts|lens|lenses)\b/],
  ["pharmacy", /\b(pharmacy|pharmacies|rx|drugstore|drugs)\b/],
  ["pets", /\b(pet|pets|dog|dogs|puppy|vet|vets|veterinary|animal|animals)\b/],
  ["health", /\b(health|healthcare|clinic|clinics|medical|medicine|doctors?|physicians?|hospital|urgent|telehealth|labs?|therapy|chiropractic|dermatology|pediatrics?|wellness)\b/],
  ["fitness", /\b(fitness|gym|gyms|yoga|pilates|crossfit|barre|workout|training)\b/],
  ["dining", /\b(restaurants?|grill|pizza|pizzeria|burgers?|diner|cafe|bbq|barbecue|tacos?|bakery|donuts?|bagels?|wings|sushi|steakhouse|eatery|kitchen and bar)\b/],
  ["travel", /\b(air|airline|airlines|airways|hotel|hotels|resort|resorts|inn|suites|cruise|cruises|travel|vacation|vacations|flights?|rail|car rental)\b/],
  ["entertainment", /\b(theme park|parks|cinema|cinemas|theatre|theater|tickets|movies|casino|concerts?|museum|zoo|aquarium|radio|news|podcasts?)\b/],
  ["education", /\b(school|schools|university|college|academy|learning|courses?|tutoring|tutors?|education)\b/],
  ["services", /\b(insurance|repair|cleaning|movers|moving|plumbing|services|legal|tax|storage)\b/],
  ["retail-beauty", /\b(beauty|cosmetics|skincare|skin care|makeup|fragrance|perfume)\b/],
  ["retail-jewelry", /\b(jewelry|jewellery|jewelers?|diamonds?|watches)\b/],
  ["retail-apparel", /\b(apparel|clothing|jeans|shoes|footwear|boots|fashion|outerwear|swimwear)\b/],
  ["retail-kids", /\b(baby|babies|kids|toys?)\b/],
  ["retail-home", /\b(home|furniture|mattress|mattresses|decor|garden|lighting|bedding|kitchen|rugs?|blinds)\b/],
  ["retail-electronics", /\b(electronics|computers?|camera|cameras|audio|laptops?)\b/],
  ["retail-sports", /\b(golf|outdoors?|outfitters|sports?|bikes?|cycles|ski|snow|fishing|tackle|running|hunting|camping)\b/],
  ["retail-food", /\b(grocery|groceries|foods?|wine|wines|coffee|tea|candy|chocolate)\b/],
  ["retail-hobbies", /\b(books?|music|comics|crafts?|games|hobby|hobbies|art supplies)\b/],
  ["retail-tools", /\b(tools?|auto|tires?|parts|farm|tractor)\b/],
  ["retail-print", /\b(print|prints|printing|office|photo|photos|stickers?)\b/],
];

/**
 * A category from a site's name and domain (names may be "Sam's Dental Studio", domains
 * "samsdental.com"): the first of WORDS whose words either has, and otherwise retail at large.
 * Domains are split at dots and dashes; words run together in one ("aspendental") are matched
 * by the health care categories' main words only, which are rare inside other words.
 */
export function deriveCategory(name: string, domain: string): Category {
  const text = `${name} ${domain.replace(/[.-]/g, " ")}`.toLowerCase().replace(/[^a-z0-9& ]+/g, " ");
  for (const [category, words] of WORDS) if (words.test(text)) return category;
  const joined = domain.toLowerCase();
  if (/dental|dentist|orthodont/.test(joined)) return "dental";
  if (/optical|eyecare|eyewear|optometr|vision/.test(joined)) return "vision";
  if (/pharmacy/.test(joined)) return "pharmacy";
  if (/health|clinic|medical/.test(joined)) return "health";
  return "retail-general";
}
