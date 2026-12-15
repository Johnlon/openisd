/** A new window the app asks for (a datasheet or repository link) opens in the user's real browser, never in
 *  place of the app window, which would leave no way back. Only web pages are handed to the operating system:
 *  any other scheme (file:, javascript:, a custom protocol handler) is refused and nothing opens (TASK-2556). */
const WEB = new Set(['https:', 'http:']);

function isWebPage(url) {
  try {
    return WEB.has(new URL(url).protocol);
  } catch {
    return false;
  }
}

function windowOpenHandler(openExternal) {
  return ({ url }) => {
    if (isWebPage(url)) openExternal(url);
    return { action: 'deny' };
  };
}

module.exports = { windowOpenHandler, isWebPage };
