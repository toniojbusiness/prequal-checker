// What a site's bot management puts up instead of the site: shared by runs (main.ts) and health checks (healthRunner.ts).

/** Page load errors of a site, or its bot management, dropping or refusing the connection. */
export const NETWORK_BLOCKS = new Set(["ERR_CONNECTION_RESET", "ERR_CONNECTION_CLOSED", "ERR_CONNECTION_REFUSED", "ERR_CONNECTION_TIMED_OUT", "ERR_TIMED_OUT", "ERR_EMPTY_RESPONSE", "ERR_HTTP2_PROTOCOL_ERROR", "ERR_SSL_PROTOCOL_ERROR", "LOAD_TIMEOUT"]);

/**
 * Page-side: whether the page is a bot manager's block page (Akamai's Access Denied, Cloudflare's,
 * Imperva's), or an error status with nothing at all on the page (People Inc.'s sign-in pages
 * answer a browser they distrust with an empty 405).
 */
export const BLOCK_PAGE = `(() => {
  const body = (document.body?.innerText ?? "").slice(0, 3000);
  const status = performance.getEntriesByType("navigation")[0]?.responseStatus ?? 0;
  return /^(access denied|403 forbidden|forbidden)\\b|attention required! \\| cloudflare|access to this page has been denied/i.test(document.title.trim())
    || /you don't have permission to access|sorry, you have been blocked|request unsuccessful\\. incapsula/i.test(body)
    || (status >= 400 && !body.trim() && !document.title.trim() && !document.querySelector("img, iframe, canvas, video, input, button, a[href]"));
})()`;
