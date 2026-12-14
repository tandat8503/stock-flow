/**
 * Soạn tin nhắn lên đơn: cho khách hàng, cho kho, cho kế toán.
 * Chỉ là hàm thuần (nhận dữ liệu → trả về chuỗi) để dễ chỉnh mẫu tin nhắn.
 */

export interface OrderLine {
  id: string
  name: string // Tên hàng gửi khách / kế toán, vd: "Bulong 8.8 16x40"
  shortName: string // Tên gửi kho (bỏ trống = dùng name), vd: "BL 16x40"
  kgPerUnit: number | null // Khối lượng 1 thùng/bao
  qty: number | null // Số thùng/bao
  unit: string // thùng, bao…
  warehouse: string // Kho xuất, vd: "Quận 6"
  price: number | null // Đơn giá (đ/kg) — chỉ gửi kế toán
}

export interface OrderDraft {
  customer: string
  lines: OrderLine[]
  taxNote: string // "Chưa thuế" / "Có thuế"
  draft: boolean // thêm dòng "Nháp"
  accountingKg: 'total' | 'perUnit' // kế toán: tổng kg hay kg/1 thùng
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** 662.4 → "662,4" ; 1234.5 → "1.234,5" */
export const kgText = (n: number) => round2(n).toLocaleString('vi-VN', { maximumFractionDigits: 2 })
/** 26000 → "26.000" */
export const moneyText = (n: number) => Math.round(n).toLocaleString('vi-VN')

export const lineKg = (l: OrderLine) => (l.kgPerUnit != null && l.qty != null ? round2(l.kgPerUnit * l.qty) : null)

const usable = (l: OrderLine) => l.name.trim() !== ''

export function totals(lines: OrderLine[]) {
  let kg = 0
  let money = 0
  let units = 0
  for (const l of lines.filter(usable)) {
    const k = lineKg(l)
    if (k != null) kg += k
    if (k != null && l.price != null) money += k * l.price
    units += l.qty ?? 0
  }
  return { kg: round2(kg), money: Math.round(money), units }
}

/** Tin gửi khách: "Tán 8.8 M16: 1 thùng 28,8kg => 23 thùng = 28,8 x 23 = 662,4kg" */
export function customerMessage(o: OrderDraft): string {
  return o.lines
    .filter(usable)
    .map((l) => {
      const name = l.name.trim()
      if (l.kgPerUnit == null || l.qty == null) return `${name}: ${l.qty != null ? `${kgText(l.qty)} ${l.unit}` : ''}`.trim()
      return `${name}: 1 ${l.unit} ${kgText(l.kgPerUnit)}kg => ${kgText(l.qty)} ${l.unit} = ${kgText(l.kgPerUnit)} x ${kgText(l.qty)} = ${kgText(lineKg(l)!)}kg`
    })
    .join('\n\n')
}

/** Tin gửi kho: gom theo kho, mỗi dòng "BL 16x40: 23 thùng" */
export function warehouseMessage(o: OrderDraft): string {
  const groups = new Map<string, OrderLine[]>()
  for (const l of o.lines.filter(usable)) {
    const k = canonicalWarehouse(l.warehouse)
    groups.set(k, [...(groups.get(k) ?? []), l])
  }
  return [...groups.entries()]
    .map(([wh, lines]) => {
      const body = lines.map((l) => `${(l.shortName || l.name).trim()}: ${l.qty != null ? kgText(l.qty) : '?'} ${l.unit}`).join('\n')
      return wh ? `${wh}:\n${body}` : body
    })
    .join('\n\n')
}

/** Tin gửi kế toán (mẫu của anh Dat) */
export function accountingMessage(o: OrderDraft): string {
  const sep = '-------------------'
  const body = o.lines
    .filter(usable)
    .map((l) => {
      const kg = o.accountingKg === 'total' ? lineKg(l) : l.kgPerUnit
      const kgPart = kg != null ? kgText(kg) : '?'
      const pricePart = l.price != null ? ` - ${moneyText(l.price)}` : ''
      return `${l.name.trim()}: ${kgPart}${pricePart}`
    })
    .join('\n')
  const foot = [o.taxNote, o.draft ? 'Nháp' : ''].filter(Boolean).join('\n')
  return [o.customer.trim() || '(Tên khách hàng)', sep, body, sep, foot].filter((s) => s !== '').join('\n')
}

export const newLine = (prev?: OrderLine): OrderLine => ({
  id: Math.random().toString(36).slice(2, 9),
  name: '',
  shortName: '',
  kgPerUnit: null,
  qty: null,
  unit: prev?.unit ?? 'thùng',
  warehouse: prev?.warehouse ?? '',
  price: null,
})

export const emptyDraft = (): OrderDraft => ({
  customer: '',
  lines: [newLine()],
  taxNote: 'Chưa thuế',
  draft: true,
  accountingKg: 'total',
})

// ---------------- Trừ kho khi lưu đơn ----------------

/**
 * Kho nào được tự trừ tồn khi lưu đơn. Kho khác (vd Quận 8) chỉ ghi chú trong đơn.
 * Thêm kho vào danh sách này nếu sau này quản lý tồn cho kho đó.
 */
export const DEDUCT_WAREHOUSES = ['Quận 6']

const norm = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]/g, '')

/** "Quận 6", "quan 6", "Q6", "Q.6" đều khớp "Quận 6" */
export function shouldDeduct(warehouse: string): boolean {
  const w = norm(warehouse)
  if (!w) return false
  return DEDUCT_WAREHOUSES.some((d) => {
    const n = norm(d) // "quan6"
    return w === n || w === n.replace('quan', 'q')
  })
}

/** Chuẩn hoá tên kho: "q6", "quan 6" → "Quận 6"; kho khác giữ nguyên. */
export function canonicalWarehouse(warehouse: string): string {
  const w = warehouse.trim()
  const x = norm(w)
  const hit = DEDUCT_WAREHOUSES.find((d) => x === norm(d) || x === norm(d).replace('quan', 'q'))
  return hit ?? w
}
