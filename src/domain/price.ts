type PriceFields = {
  priceBase?: string | number | null
  taxRate?: string | number | null
  priceTaxIncluded?: string | number | null
}

type PricePatch = { taxRate?: string; priceTaxIncluded?: string }

export function calculateTaxIncluded({ priceBase, taxRate }: Readonly<PriceFields>): string {
  const base = String(priceBase ?? '')
  const rate = String(taxRate ?? '')
  if (!/^[0-9]{1,12}$/.test(base) || !/^[0-9]{1,3}(\.[0-9]{1,2})?$/.test(rate)) return ''

  // 税率を0.01%単位の整数にし、最後の除算で1円未満を切り捨てる。
  const [whole, fraction = ''] = rate.split('.')
  const points = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
  if (points > 10000n) return ''
  return String((BigInt(base) * (10000n + points)) / 10000n)
}

export function legacyPricePatch(fields: Readonly<PriceFields>): PricePatch {
  // 空文字は旧入力額を保持するための明示的な値。未登録の税率だけを補う。
  if (fields.taxRate != null) return {}
  const taxRate = '10'
  const calculated = calculateTaxIncluded({ priceBase: fields.priceBase, taxRate })
  const saved = String(fields.priceTaxIncluded ?? '')
  if (saved === '') return { taxRate, priceTaxIncluded: calculated }
  return { taxRate: saved === calculated ? taxRate : '' }
}
