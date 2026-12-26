'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { validateOrder, normalizePhone } = require('../lib/order');

const base = { name: 'محمد بن علي', phone: '0555123456', offer: '2', size: 'L', wilaya: '16', commune: 'باب الوادي', delivery: 'home', qty: 1 };

test('phone normalization', () => {
  assert.strictEqual(normalizePhone('+213 555 12 34 56'), '0555123456');
  assert.strictEqual(normalizePhone('00213661234567'), '0661234567');
  assert.strictEqual(normalizePhone('٠٧٧١٢٣٤٥٦٧'), '0771234567');
});

test('valid order: server computes price', () => {
  const { order, errors } = validateOrder(base);
  assert.ok(!errors, JSON.stringify(errors));
  assert.strictEqual(order.subtotal, 3300);
  assert.strictEqual(order.shipping, 500);
  assert.strictEqual(order.total, 3800);
});

test('desk rate and quantity', () => {
  const { order } = validateOrder({ ...base, delivery: 'desk', qty: 2, offer: '1' });
  assert.strictEqual(order.total, 1900 * 2 + 400);
  assert.strictEqual(order.pieces, 20);
  assert.ok(validateOrder({ ...base, offer: '3' }).errors.offer, 'offer 3 removed');
});

test('rejects bad phone, name, size, commune', () => {
  const { errors } = validateOrder({ ...base, phone: '0455123456', name: 'a1', size: 'S', commune: 'xyz' });
  assert.ok(errors.phone && errors.name && errors.size && errors.commune);
});

test('no stop desk in wilaya 52', () => {
  const w = require('../public/data/wilayas.json').find((x) => x.code === '52');
  const { errors } = validateOrder({ ...base, wilaya: '52', commune: w.communes[0], delivery: 'desk' });
  assert.ok(errors.delivery);
});

test('wilayas without rates are not offered', () => {
  const codes = require('../public/data/wilayas.json').map((w) => w.code);
  assert.ok(!codes.includes('50') && !codes.includes('54') && !codes.includes('56'));
  assert.strictEqual(codes.length, 55);
});

test('order carries French commune name and wilaya code for carriers', () => {
  const { order } = validateOrder(base);
  assert.strictEqual(order.wilayaCode, '16');
  assert.strictEqual(order.communeFr, 'Bab El Oued');
  assert.strictEqual(order.deliveryType, 'home');
});

test('pack2: 10-piece comfort pack at 3400, price set by server', () => {
  const { order, errors } = validateOrder({ ...base, offer: '10', price: 1 });
  assert.ok(!errors, JSON.stringify(errors));
  assert.strictEqual(order.subtotal, 3400);
  assert.strictEqual(order.pieces, 10);
  assert.match(order.offer, /باك الراحة/);
});
