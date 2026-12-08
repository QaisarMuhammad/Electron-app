'use strict';
// THE CUSTOMER DISPLAY on a second screen (src/main/windows/customerDisplay.js, owner 2026-12-08): off by default; on, one borderless window on the
// screen that is not the POS window's, loading <server>/vendor/customer-display/, never focusable, following the screens and the setting.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const { createCustomerDisplay, pickCustomerDisplay, customerDisplayUrl, isDisplayPage } = require('../../src/main/windows/customerDisplay');
const { DEFAULTS, validateGeneral } = require('../../src/main/config');

const POS_SCREEN = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } };
const CUSTOMER_SCREEN = { id: 2, bounds: { x: 1920, y: 0, width: 1024, height: 600 } };

function fakes({ displays = [POS_SCREEN, CUSTOMER_SCREEN], serverUrl = 'https://gadgetspos.com/vendor/point-of-sale?active=buy' } = {}) {
  const created = [];
  class FakeWindow extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.destroyed = false;
      this.loaded = null;
      this.shownInactive = false;
      this.webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler: (fn) => { this.openHandler = fn; } });
      created.push(this);
    }
    loadURL(url) { this.loaded = url; return Promise.resolve(); }
    showInactive() { this.shownInactive = true; }
    isDestroyed() { return this.destroyed; }
    close() { this.destroyed = true; this.emit('closed'); }
  }
  const screen = Object.assign(new EventEmitter(), {
    list: displays,
    getAllDisplays() { return this.list; },
    getDisplayMatching() { return this.list[0]; },
  });
  const main = Object.assign(new EventEmitter(), { isDestroyed: () => false, getBounds: () => POS_SCREEN.bounds });
  const log = { info: () => {}, error: () => {} };
  let url = serverUrl;
  const display = createCustomerDisplay({ BrowserWindow: FakeWindow, screen, getMainWindow: () => main, getServerUrl: () => url, platform: 'win32', log });
  return { display, created, screen, main, setUrl: (next) => { url = next; } };
}

test('off by default; the General tab may switch it (a boolean, like the other switches)', () => {
  assert.deepEqual(DEFAULTS.customerDisplay, { enabled: false });
  assert.deepEqual(validateGeneral({ customerDisplay: true }).value, { customerDisplay: true });
  assert.equal(validateGeneral({ customerDisplay: 'yes' }).ok, false);
});

test('the screen for the customer is the one without the POS window; with one screen there is none', () => {
  assert.equal(pickCustomerDisplay([POS_SCREEN, CUSTOMER_SCREEN], 1), CUSTOMER_SCREEN);
  assert.equal(pickCustomerDisplay([POS_SCREEN, CUSTOMER_SCREEN], 2), POS_SCREEN, 'the POS window moved to the other screen');
  assert.equal(pickCustomerDisplay([POS_SCREEN], 1), null);
  assert.equal(pickCustomerDisplay(undefined, 1), null);
});

test('the page is the display page of the POS server; nothing else is opened in that window', () => {
  assert.equal(customerDisplayUrl('https://gadgetspos.com/vendor/point-of-sale?active=buy'), 'https://gadgetspos.com/vendor/customer-display/');
  assert.equal(customerDisplayUrl('http://192.168.1.5:3001/vendor/point-of-sale'), 'http://192.168.1.5:3001/vendor/customer-display/');
  for (const bad of ['file:///etc/passwd', 'javascript:alert(1)', 'not a url', '', null]) assert.equal(customerDisplayUrl(bad), null, String(bad));
  const page = 'https://gadgetspos.com/vendor/customer-display/';
  assert.equal(isDisplayPage('https://gadgetspos.com/vendor/customer-display', page), true);
  for (const other of ['https://gadgetspos.com/vendor/point-of-sale', 'https://evil.example/vendor/customer-display/', 'nonsense']) assert.equal(isDisplayPage(other, page), false, other);
});

test('switched on: one borderless, full-screen, never-focusable window on the customer screen, shown without taking the focus', () => {
  const { display, created } = fakes();
  display.sync(false);
  assert.equal(created.length, 0, 'off: nothing');
  display.sync(true);
  assert.equal(created.length, 1);
  const win = created[0];
  assert.deepEqual([win.options.x, win.options.y, win.options.width, win.options.height], [1920, 0, 1024, 600]);
  assert.equal(win.options.frame, false);
  assert.equal(win.options.fullscreen, true);
  assert.equal(win.options.focusable, false);
  assert.equal(win.options.skipTaskbar, true);
  assert.equal(win.options.webPreferences.nodeIntegration, false);
  assert.equal(win.options.webPreferences.contextIsolation, true);
  assert.equal(win.options.webPreferences.preload, undefined, 'a plain web page: no preload, no desktop bridge');
  assert.equal(win.loaded, 'https://gadgetspos.com/vendor/customer-display/');
  win.emit('ready-to-show');
  assert.equal(win.shownInactive, true);
  assert.deepEqual(win.openHandler(), { action: 'deny' });
  let prevented = false;
  win.webContents.emit('will-navigate', { preventDefault: () => { prevented = true; } }, 'https://gadgetspos.com/vendor/point-of-sale');
  assert.equal(prevented, true, 'it stays on the display page');
  display.sync();
  assert.equal(created.length, 1, 'a second sync changes nothing');
});

test('it follows: the screen unplugged closes it, plugged in again opens it, the setting off closes it, a new server address reopens it', () => {
  const { display, created, screen, setUrl } = fakes();
  display.sync(true);
  screen.list = [POS_SCREEN];
  screen.emit('display-removed');
  assert.equal(created[0].destroyed, true);
  screen.list = [POS_SCREEN, CUSTOMER_SCREEN];
  screen.emit('display-added');
  assert.equal(created.length, 2);
  setUrl('https://rtech.gadgetspos.com/vendor/point-of-sale');
  display.sync();
  assert.equal(created.length, 3);
  assert.equal(created[2].loaded, 'https://rtech.gadgetspos.com/vendor/customer-display/');
  display.sync(false);
  assert.equal(created[2].destroyed, true);
  assert.equal(display.window, null);
});

test('wiring: built with the services, synced when the POS has loaded and when the setting or the address changes, closed with the POS window; the General tab has the switch', () => {
  const index = readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'index.js'), 'utf8');
  assert.match(index, /customerDisplay = createCustomerDisplay\(\{ BrowserWindow: WindowClass, screen: electron\.screen, getMainWindow, getServerUrl, platform, log \}\);/);
  assert.match(index, /if \(customerDisplay && config\) customerDisplay\.sync\(config\.get\('customerDisplay\.enabled', false\) === true\);/);
  assert.match(index, /if \(customerDisplay\) customerDisplay\.close\(\);/);
  const html = readFileSync(path.join(__dirname, '..', '..', 'src', 'renderer', 'settings.html'), 'utf8');
  assert.match(html, /id="sw-customer-display"/);
  const general = readFileSync(path.join(__dirname, '..', '..', 'src', 'renderer', 'shared', 'settings-general.js'), 'utf8');
  assert.match(general, /customerDisplay: el\.customer\.checked/);
});
