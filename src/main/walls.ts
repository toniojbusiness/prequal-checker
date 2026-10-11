// What a site's bot management puts up instead of the site: shared by runs (main.ts) and health checks (healthRunner.ts).

/** Page load errors of a site, or its bot management, dropping or refusing the connection. */
export const NETWORK_BLOCKS = new Set(["ERR_CONNECTION_RESET", "ERR_CONNECTION_CLOSED", "ERR_CONNECTION_REFUSED", "ERR_CONNECTION_TIMED_OUT", "ERR_TIMED_OUT", "ERR_EMPTY_RESPONSE", "ERR_HTTP2_PROTOCOL_ERROR", "ERR_SSL_PROTOCOL_ERROR", "LOAD_TIMEOUT"]);

/** Page-side: whether the page is a bot manager's block page (Akamai's Access Denied, Cloudflare's, Imperva's). */
export const BLOCK_PAGE = `(() => {
  const body = (document.body?.innerText ?? "").slice(0, 3000);
  return /^(access denied|403 forbidden|forbidden)\\b|attention required! \\| cloudflare|access to this page has been denied/i.test(document.title.trim())
    || /you don't have permission to access|sorry, you have been blocked|request unsuccessful\\. incapsula/i.test(body);
})()`;
