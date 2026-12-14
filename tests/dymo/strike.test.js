'use strict';
// THE LINE THROUGH THE OLD PRICE of a sale label (owner 2026-12-14): across the middle of the price and as long as the price, on every sale template, through the real plan.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildLabelPlan } = require('../../src/main/printing/dymo/plan');
const { prepareLabelXml } = require('../../src/main/printing/dymo/script');
const { fitStrikeLine, STRUCK_TEXTS, LINE_BOX } = require('../../src/main/printing/dymo/strike');

const LABELS = path.join(__dirname, '..', '..', 'labels');
const load = (file) => prepareLabelXml(fs.readFileSync(path.join(LABELS, file), 'utf8'));
const box = (xml, tag, name) => {
  const body = xml.slice(xml.search(new RegExp(`<${tag}>\\s*<Name>${name}</Name>`)));
  const found = /<X>([\d.]+)<\/X>\s*<Y>([\d.]+)<\/Y>\s*<\/DYMOPoint>\s*<Size>\s*<Width>([\d.]+)<\/Width>\s*<Height>([\d.]+)</.exec(body);
  const [x, y, w, h] = found.slice(1).map(Number);
  return { x, y, w, h, align: (/<HorizontalAlignment>(\w+)</.exec(body) || [])[1] };
};
const near = (a, b, message) => assert.ok(Math.abs(a - b) < 0.0015, `${message}: ${a} != ${b}`);

const SALE_TEMPLATES = fs.readdirSync(LABELS).filter((file) => file.endsWith('.dymo') && !/ - Copy/.test(file)).filter((file) => {
  const xml = load(file);
  return /<LineObject>\s*<Name>LineObject0</.test(xml) && STRUCK_TEXTS.some((name) => new RegExp(`<Name>${name}</Name>`).test(xml));
});

test('the sale templates are the ones expected', () => {
  assert.deepEqual(SALE_TEMPLATES.sort(), ['70_54_Labeldesign13_saleTag.dymo', '70_54_Labeldesign3.dymo', '70_54_Labeldesign_sale.dymo', 'Labeldesign13_saleTag.dymo', 'Labeldesign3.dymo', 'Labeldesign_sale.dymo']);
});

test('on every sale template the line crosses the middle of the price and is about as long as the price, not the whole box', () => {
  for (const file of SALE_TEMPLATES) {
    const xml = load(file);
    const name = STRUCK_TEXTS.find((n) => new RegExp(`<Name>${n}</Name>`).test(xml));
    const price = box(xml, 'TextObject', name);
    for (const value of ['£9', '£699', '£1,299.99', 'PKR 250,000']) {
      const line = box(fitStrikeLine(xml, [{ kind: 'text', name, value }]), 'LineObject', 'LineObject0');
      near(line.y + line.h / 2, price.y + price.h / 2, `${file} ${value}: the middle`);
      near(line.h, LINE_BOX, `${file}: a box with a real height`);
      assert.ok(line.x >= price.x - 0.001 && line.x + line.w <= price.x + price.w + 0.001, `${file} ${value}: inside the price's box`);
      // the side the price is aligned to
      if (price.align === 'Right') near(line.x + line.w, price.x + price.w, `${file}: right`);
      else if (price.align === 'Center') near(line.x + line.w / 2, price.x + price.w / 2, `${file}: centre`);
      else near(line.x, price.x, `${file}: left`);
    }
    const short = box(fitStrikeLine(xml, [{ kind: 'text', name, value: '£9' }]), 'LineObject', 'LineObject0');
    const long = box(fitStrikeLine(xml, [{ kind: 'text', name, value: '£1,299.99' }]), 'LineObject', 'LineObject0');
    assert.ok(short.w < long.w, `${file}: a longer price has a longer line`);
    assert.ok(short.w < price.w * 0.75, `${file}: a short price does not get a line to the end of its box (${short.w} of ${price.w})`);
  }
});

test('the label of the report (32x57, design 2, on sale): the plan strikes £699 and only £699', () => {
  const payload = { size: '32x57', design: '2', barcodefinal: { printer: 'dymo', title: 'APPLE IPHONE 16 PRO', barcode: '350000000106702', price: '699', salePrice: '620', regular_price: '699', isSale: true, currency: 'GBP', conditionObject: { grade: 'B' } } };
  const { plans } = buildLabelPlan(payload, { currencySymbol: () => '£' });
  const struck = plans[0].ops.find((op) => STRUCK_TEXTS.includes(op.name));
  if (!struck || !struck.value) return assert.fail(`no old price in the plan of ${plans[0].templateFile}: ${JSON.stringify(plans[0].ops.map((op) => op.name))}`);
  assert.equal(plans[0].templateFile, 'Labeldesign3.dymo', 'the name + QR sale label');
  const xml = load(plans[0].templateFile);
  const fitted = fitStrikeLine(xml, plans[0].ops);
  const price = box(xml, 'TextObject', struck.name);
  const line = box(fitted, 'LineObject', 'LineObject0');
  near(line.y + line.h / 2, price.y + price.h / 2, 'the middle of the price');
  assert.ok(line.w > 0.2 && line.w < 0.32, `about the width of "${struck.value}": ${line.w}"`);
  // nothing else in the label moved
  assert.equal(fitted.replace(/<LineObject>.*?<\/LineObject>/s, ''), xml.replace(/<LineObject>.*?<\/LineObject>/s, ''));
});

test('a label that strikes nothing is opened exactly as the template is', () => {
  for (const file of ['Labeldesign2.dymo', 'Labeldesign3.dymo', 'Labeldesign_sale.dymo']) {
    const xml = load(file);
    assert.equal(fitStrikeLine(xml, [{ kind: 'text', name: 'TEXT_3', value: '£620' }]), xml);
    assert.equal(fitStrikeLine(xml, [{ kind: 'text', name: 'Text_was', value: '' }]), xml);
  }
});
