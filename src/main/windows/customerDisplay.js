'use strict';

/**
 * THE CUSTOMER DISPLAY on a second screen (owner 2026-12-08: "the customer sees the order in the cart live; between orders the logo, deals and slides").
 *
 * With Settings > General > "Show the customer display on the second screen" on (`customerDisplay.enabled`, off by default: a computer's second
 * screen is often the staff's own), the app opens one borderless, full-screen window on the screen that is NOT showing the POS window and loads the
 * dashboard's own display page (`<server>/vendor/customer-display/`). It never takes the focus from the till (not focusable, shown inactive).
 *
 * The page gets the till's cart by itself: both windows are pages of the same server in the app's one session, so the dashboard's BroadcastChannel and
 * localStorage reach it (utils/customerDisplay in the dashboard). No new IPC, no preload: the window is a plain web page, and like every window it passes
 * through the navigation guards (`installWebContentsGuards`); its own handlers below keep it on the display page.
 *
 * It follows the screens: plugged in, unplugged, the POS window moved to the other screen, the setting switched, the POS window closed.
 */

const DISPLAY_PATH = '/vendor/customer-display/';

/**
 * The screen for the customer: the first one other than the POS window's. Null with fewer than two screens. Pure.
 * @param {Array<{id: number}>} displays  screen.getAllDisplays()
 * @param {number|null|undefined} posDisplayId  the screen showing most of the POS window
 */
function pickCustomerDisplay(displays, posDisplayId) {
  if (!Array.isArray(displays) || displays.length < 2) return null;
  return displays.find((display) => display && display.id !== posDisplayId) || null;
}

/**
 * The display page of the POS's server (the saved address's origin), or null when the address is not http(s). Pure.
 * @param {unknown} serverUrl
 */
function customerDisplayUrl(serverUrl) {
  if (typeof serverUrl !== 'string') return null;
  try {
    const url = new URL(serverUrl);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return `${url.origin}${DISPLAY_PATH}`;
  } catch (err) {
    return null;
  }
}

/** Whether `target` is the display page of the same origin as `displayUrl` (the window opens nothing else). Pure. */
function isDisplayPage(target, displayUrl) {
  try {
    const asked = new URL(target);
    const wanted = new URL(displayUrl);
    return asked.origin === wanted.origin && asked.pathname.replace(/\/+$/, '') === wanted.pathname.replace(/\/+$/, '');
  } catch (err) {
    return false;
  }
}

/**
 * @param {object} deps
 * @param {Function} deps.BrowserWindow
 * @param {{ getAllDisplays: Function, getDisplayMatching: Function, on: Function }} deps.screen
 * @param {() => (Electron.BrowserWindow|null)} deps.getMainWindow
 * @param {() => string} deps.getServerUrl
 * @param {string} deps.platform
 * @param {{ info: Function, error: Function }} deps.log
 * @returns {{ sync: (enabled?: boolean) => void, close: () => void, readonly window: (Electron.BrowserWindow|null) }}
 */
function createCustomerDisplay({ BrowserWindow, screen, getMainWindow, getServerUrl, platform, log }) {
  let win = null;
  let shownOn = null;
  let shownUrl = null;
  let enabled = false;
  let watchedMain = null;

  const close = () => {
    const current = win;
    win = null;
    shownOn = null;
    shownUrl = null;
    if (current && !current.isDestroyed()) current.close();
  };

  const sync = (on) => {
    try {
      if (on !== undefined) enabled = on === true;
      const main = getMainWindow();
      if (!enabled || !main || main.isDestroyed()) return close();
      if (watchedMain !== main) {
        // the POS window moved to the other screen: the customer window changes sides
        watchedMain = main;
        main.on('moved', () => sync());
      }
      const posDisplay = screen.getDisplayMatching(main.getBounds());
      const target = pickCustomerDisplay(screen.getAllDisplays(), posDisplay ? posDisplay.id : null);
      const url = customerDisplayUrl(getServerUrl());
      if (!target || !url) return close();
      // already there, with the page of the server the POS uses (a changed address reopens it)
      if (win && !win.isDestroyed() && shownOn === target.id && shownUrl === url) return;
      close();
      const { x, y, width, height } = target.bounds;
      const created = new BrowserWindow({
        x,
        y,
        width,
        height,
        title: 'Customer display',
        frame: false,
        show: false,
        fullscreen: platform !== 'darwin',
        simpleFullscreen: platform === 'darwin',
        skipTaskbar: true,
        focusable: false,
        autoHideMenuBar: true,
        backgroundColor: '#0F172A',
        webPreferences: {
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          webSecurity: true,
          allowRunningInsecureContent: false,
          webviewTag: false,
          spellcheck: false,
          devTools: false,
        },
      });
      win = created;
      shownOn = target.id;
      shownUrl = url;
      created.webContents.on('will-navigate', (event, target2) => {
        if (!isDisplayPage(target2, url)) event.preventDefault();
      });
      created.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      created.once('ready-to-show', () => {
        if (!created.isDestroyed()) created.showInactive();
      });
      created.on('closed', () => {
        if (win === created) {
          win = null;
          shownOn = null;
          shownUrl = null;
        }
      });
      Promise.resolve(created.loadURL(url)).catch((err) => log.error('customer display: the page did not load', err && err.message ? err.message : String(err)));
      log.info(`customer display: shown on screen ${target.id}`);
    } catch (err) {
      log.error('customer display: could not be shown', err && err.message ? err.message : String(err));
    }
    return undefined;
  };

  // the screens plugged in or out (a harness without a screen module: nothing to follow)
  if (screen && typeof screen.on === 'function') {
    for (const name of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(name, () => sync());
  }

  return {
    sync,
    close,
    get window() {
      return win;
    },
  };
}

module.exports = { createCustomerDisplay, pickCustomerDisplay, customerDisplayUrl, isDisplayPage, DISPLAY_PATH };
