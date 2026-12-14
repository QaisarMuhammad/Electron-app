'use strict';

/**
 * The line through the old price of a sale label, fitted to the price it strikes.
 *
 * DYMO draws a horizontal line that has (almost) no height about 0.05" LOWER than where it is placed, so the flat LineObject0 of the v2 templates printed under the
 * price like an underline, and ran on past it to the end of the price's box (owner, 2026-12-14, an iPhone label; v1 gave the line a tall box). Just before the label
 * is opened the line gets a real height again, centred on the price, and the length of the price, on the side the price is aligned to.
 *
 * Pure module: no electron, no fs.
 */

/** The objects that hold an old price (plan.js: saleFill and design13Fill use Text_was, design7Fill uses TextObject9). */
const STRUCK_TEXTS = ['Text_was', 'TextObject9'];
/** Inches. Centred on the text, a box this high lands on its middle whether DYMO draws at the box's centre or ~0.05" under its top. */
const LINE_BOX = 0.1;
/** Inches the line shows past the price. */
const OVERSHOOT = 0.02;
/** AlwaysFit: the letters are about this much smaller than the box is high (measured on a printed label). */
const BOX_PER_EM = 1.2;

/** Arial Bold advance width, in em. */
const advance = (character) => {
  if (/[ .,:;'|!]/.test(character)) return 0.278;
  return /[A-Z]/.test(character) ? 0.7 : 0.556;
};

const LAYOUT = /(<ObjectLayout>\s*<DYMOPoint>\s*<X>)([\d.]+)(<\/X>\s*<Y>)([\d.]+)(<\/Y>\s*<\/DYMOPoint>\s*<Size>\s*<Width>)([\d.]+)(<\/Width>\s*<Height>)([\d.]+)(<\/Height>)/;

/** Where `<tag><Name>name</Name> ... </tag>` is in the XML, or null. */
function objectAt(xml, tag, name) {
  const opening = new RegExp(`<${tag}>\\s*<Name>${name}</Name>`).exec(xml);
  if (!opening) return null;
  const end = xml.indexOf(`</${tag}>`, opening.index);
  return end < 0 ? null : { start: opening.index, end, body: xml.slice(opening.index, end) };
}

const boxOf = (body) => {
  const found = LAYOUT.exec(body);
  return found ? { x: Number(found[2]), y: Number(found[4]), w: Number(found[6]), h: Number(found[8]) } : null;
};

/**
 * @param {string} labelXml  the prepared template XML
 * @param {Array<{ kind: string, name: string, value: string }>} ops  the plan's operations
 * @returns {string} the XML with LineObject0 across the middle of the old price; unchanged when the label strikes nothing.
 */
function fitStrikeLine(labelXml, ops) {
  const struck = ops.find((op) => op.kind === 'text' && STRUCK_TEXTS.includes(op.name) && op.value);
  if (!struck) return labelXml;
  const text = objectAt(labelXml, 'TextObject', struck.name);
  const line = objectAt(labelXml, 'LineObject', 'LineObject0');
  const box = text && boxOf(text.body);
  if (!line || !box || !boxOf(line.body)) return labelXml;

  const width = [...struck.value].reduce((sum, character) => sum + advance(character), 0);
  const em = Math.min(box.h / BOX_PER_EM, box.w / width);
  const length = Math.min(box.w, width * em + OVERSHOOT);
  const aligned = (/<HorizontalAlignment>(\w+)</.exec(text.body) || [])[1];
  const spare = box.w - length;
  const x = box.x + (aligned === 'Right' ? spare : aligned === 'Center' ? spare / 2 : 0);
  const y = box.y + box.h / 2 - LINE_BOX / 2;

  const moved = line.body.replace(LAYOUT, (all, a, oldX, b, oldY, c, oldW, d, oldH, e) => `${a}${x.toFixed(6)}${b}${y.toFixed(6)}${c}${length.toFixed(6)}${d}${LINE_BOX.toFixed(6)}${e}`);
  return labelXml.slice(0, line.start) + moved + labelXml.slice(line.end);
}

module.exports = { fitStrikeLine, STRUCK_TEXTS, LINE_BOX };
