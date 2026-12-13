'use strict';

// A window reused by name (POS <-> Dashboard) is brought to the front; nothing else raises a window.
const test = require('node:test');
const assert = require('node:assert');
const { raiseWhenReused } = require('../../src/main/raise');

const frame = (processId, routingId) => ({ processId, routingId, get top() { return this; } });

function setup({ visible = true, minimized = false, platform = 'win32', quiet = false } = {}) {
  const calls = [];
  let listener = null;
  const contents = { mainFrame: frame(1, 1), on: (name, fn) => { assert.strictEqual(name, 'will-navigate'); listener = fn; } };
  const window = { isDestroyed: () => false, isVisible: () => visible, isMinimized: () => minimized, restore: () => calls.push('restore'), show: () => calls.push('show'), focus: () => calls.push('focus') };
  raiseWhenReused(contents, { app: { focus: (o) => calls.push(`app.focus ${o.steal}`) }, BrowserWindow: { fromWebContents: () => window }, platform, quiet });
  const go = (details) => { listener({ url: 'https://dashboard.example.com/vendor/point-of-sale', initiator: frame(2, 7), defaultPrevented: false, ...details }); return calls.splice(0); };
  return { go, contents };
}

test('another window asking this one to load a page brings it forward', () => {
  assert.deepStrictEqual(setup().go({}), ['show', 'focus']);
  assert.deepStrictEqual(setup({ minimized: true, visible: false }).go({}), ['restore', 'show', 'focus']);
  assert.deepStrictEqual(setup({ platform: 'darwin' }).go({}), ['show', 'focus', 'app.focus true']);
  assert.deepStrictEqual(setup({ platform: 'darwin', quiet: true }).go({}), ['show', 'focus']);
});

test('a page moving itself, its own frames, a refused or non-web navigation, and a hidden window raise nothing', () => {
  const { go, contents } = setup();
  assert.deepStrictEqual(go({ initiator: contents.mainFrame }), []);
  assert.deepStrictEqual(go({ initiator: { processId: 9, routingId: 9, top: frame(1, 1) } }), []);
  assert.deepStrictEqual(go({ initiator: undefined }), []);
  assert.deepStrictEqual(go({ defaultPrevented: true }), []);
  assert.deepStrictEqual(go({ url: 'about:blank' }), []);
  assert.deepStrictEqual(setup({ visible: false }).go({}), []);
});
