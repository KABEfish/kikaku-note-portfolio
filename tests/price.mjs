import assert from 'node:assert/strict'
import { calculateTaxIncluded, legacyPricePatch } from '../src/domain/price.ts'

for (const [priceBase, taxRate, expected] of [
  [0, 10, '0'],
  ['00100', '0', '100'],
  ['1999', '8', '2158'],
  ['2000', '8.25', '2165'],
  ['10000', '0.01', '10001'],
  ['999999999999', '100.00', '1999999999998'],
  ['1000000000000', '10', ''],
  ['-1', '10', ''],
  ['1.5', '10', ''],
  ['', '10', ''],
  [null, 10, ''],
  [100, '', ''],
  [100, undefined, ''],
  [100, '100.01', ''],
  [100, '-1', ''],
  [100, '1.234', ''],
  [100, '1e1', ''],
]) {
  assert.equal(
    calculateTaxIncluded({ priceBase, taxRate }),
    expected,
    [priceBase, taxRate].join('/'),
  )
}

assert.deepEqual(legacyPricePatch({}), { taxRate: '10', priceTaxIncluded: '' })
assert.deepEqual(legacyPricePatch({ priceBase: 2000, taxRate: null }), {
  taxRate: '10',
  priceTaxIncluded: '2200',
})
assert.deepEqual(legacyPricePatch({ priceBase: 2000, priceTaxIncluded: 2200 }), { taxRate: '10' })
assert.deepEqual(legacyPricePatch({ priceBase: 2000, priceTaxIncluded: 0 }), { taxRate: '' })
for (const taxRate of [0, '8', '']) {
  assert.deepEqual(legacyPricePatch({ priceBase: 2000, taxRate, priceTaxIncluded: '2160' }), {})
}
const old = Object.freeze({ priceBase: '2000', priceTaxIncluded: '2160' })
const restored = { ...old, ...legacyPricePatch(old) }
assert.deepEqual(restored, { ...old, taxRate: '' })
assert.deepEqual(legacyPricePatch(restored), {})
console.log('PASS tax calculation and legacy prices')
