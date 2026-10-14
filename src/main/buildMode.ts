/** build.mjs's PQ_BUILD; not defined in a bundle build.mjs didn't make (the tests'). */
declare const __PQ_BUILD__: unknown;

/**
 * Which app this is (build.mjs, PQ_BUILD): "internal", with every site of src/main/sites/ in it,
 * for the owner's runs, the spool runners and the workers adding sites; or "customer", with none,
 * which runs only sites of the backend's signed catalog (api/sitesService.ts), and never a site
 * from anywhere else. A bundle build.mjs didn't make is internal.
 */
export const BUILD: "internal" | "customer" = typeof __PQ_BUILD__ !== "undefined" && __PQ_BUILD__ === "customer" ? "customer" : "internal";
