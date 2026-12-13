'use strict';

/**
 * The dashboard's "POS" button and the POS's "Dashboard" button reuse one window by its name (`window.open(url, 'pos-window')`). Chromium then only
 * loads the page in that window, which stays behind the current one, and the cashier has to pick it from the taskbar or the Dock. This brings it to
 * the front.
 *
 * A main-frame navigation asked for by ANOTHER window is exactly that reuse (checked on Electron 32: the target gets `will-navigate` with the asking
 * frame as `initiator`, and no window-open handler runs). A page navigating itself, or from one of its own frames, is not one. It is registered after
 * the navigation guards, so a navigation they refuse (`defaultPrevented`) raises nothing.
 *
 * @param {Electron.WebContents} contents
 * @param {object} deps  { app, BrowserWindow, platform, quiet }  `quiet`: a harness run, which never takes focus from the developer
 */
function raiseWhenReused(contents, { app, BrowserWindow, platform, quiet = false }) {
  contents.on('will-navigate', (details) => {
    try {
      const from = details && details.initiator;
      if (!from || details.defaultPrevented || !/^https?:/i.test(String(details.url))) return;
      const asking = from.top || from;
      const own = contents.mainFrame;
      if (own && asking.processId === own.processId && asking.routingId === own.routingId) return;
      const window = BrowserWindow.fromWebContents(contents);
      // a hidden window (one used for printing) stays hidden; a minimised one counts as "open"
      if (!window || window.isDestroyed() || !(window.isVisible() || window.isMinimized())) return;
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
      // macOS keeps another window in front unless the app is told to take it
      if (platform === 'darwin' && !quiet) app.focus({ steal: true });
    } catch {
      // the page still loads in its window; it is only not brought forward
    }
  });
}

module.exports = { raiseWhenReused };
