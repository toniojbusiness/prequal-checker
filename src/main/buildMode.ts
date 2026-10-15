/** build.mjs's PQ_BUILD; not defined in a bundle build.mjs didn't make (the tests'). */
declare const __PQ_BUILD__: unknown;
/** build.mjs's health check address (scripts/catalog.mjs, mainDefines): an internal build's, null in a customer's. */
declare const __PQ_HEALTH_EMAIL__: unknown;

/**
 * Which app this is (build.mjs, PQ_BUILD): "internal", with every site of src/main/sites/ in it,
 * for the owner's runs, the spool runners and the workers adding sites; or "customer", with none,
 * which runs only sites of the backend's signed catalog (api/sitesService.ts), and never a site
 * from anywhere else. A bundle build.mjs didn't make is internal.
 */
export const BUILD: "internal" | "customer" = typeof __PQ_BUILD__ !== "undefined" && __PQ_BUILD__ === "customer" ? "customer" : "internal";

/**
 * The address the health check fills in, in place of the profile's: an internal build's (the
 * owner's, scripts/catalog.mjs), none in a customer's, nor in a bundle build.mjs didn't make. With
 * none, a check fills in the profile's own and never sends it (healthCheck.ts, healthProfile).
 */
export const HEALTH_EMAIL: string | null = typeof __PQ_HEALTH_EMAIL__ === "string" ? __PQ_HEALTH_EMAIL__ : null;
