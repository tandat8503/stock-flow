/**
 * Logic tính tồn — gom về một chỗ để dễ bổ sung nghiệp vụ sau này.
 *
 * Quy tắc hiện tại (giống file Google Sheet):
 *  - Tồn hiện tại = Tồn đầu kỳ + Tổng nhập − Tổng xuất + Điều chỉnh (theo cột Số lượng).
 *  - Điều chỉnh = các lần bấm "Cập nhật tồn" (khách trả, kiểm kho đếm thiếu/dư…), có lưu lý do.
 *  - Dòng chỉ có Khối lượng (kg), không có Số lượng → KHÔNG trừ vào tồn.
 *  - Trạng thái: ≤ 0 "Hết hàng"; ≤ Tồn tối thiểu "Sắp hết"; còn lại "Còn hàng".
 */
import type { Adjustment, Issue, Movement, Product, Receipt, ReportRow, StockRow, StockStatus } from '../types'

/** Số lượng của một dòng được tính vào tồn. Đổi hàm này nếu muốn quy đổi kg → bao. */
export function countedQty(m: Movement, _product?: Product): number {
  return m.qty ?? 0
}

export function stockStatus(current: number, minQty: number | null): StockStatus {
  if (current <= 1e-9) return 'out'
  if (minQty != null && current <= minQty) return 'low'
  return 'ok'
}

export const STATUS_LABEL: Record<StockStatus, string> = {
  ok: 'Còn hàng',
  low: 'Sắp hết',
  out: 'Hết hàng',
}

function sumBy(rows: Movement[], products: Map<number, Product>, filter?: (m: Movement) => boolean) {
  const map = new Map<number, number>()
  for (const m of rows) {
    if (filter && !filter(m)) continue
    map.set(m.productId, (map.get(m.productId) ?? 0) + countedQty(m, products.get(m.productId)))
  }
  return map
}

function sumAdj(adjs: Adjustment[], filter?: (a: Adjustment) => boolean) {
  const map = new Map<number, number>()
  for (const a of adjs) {
    if (filter && !filter(a)) continue
    map.set(a.productId, (map.get(a.productId) ?? 0) + a.delta)
  }
  return map
}

export function computeStock(products: Product[], receipts: Receipt[], issues: Issue[], adjustments: Adjustment[] = []): StockRow[] {
  const pMap = new Map(products.map((p) => [p.id!, p]))
  const ins = sumBy(receipts, pMap)
  const outs = sumBy(issues, pMap)
  const adj = sumAdj(adjustments)
  return products.map((product) => {
    const totalIn = ins.get(product.id!) ?? 0
    const totalOut = outs.get(product.id!) ?? 0
    const totalAdj = adj.get(product.id!) ?? 0
    const current = product.openingQty + totalIn - totalOut + totalAdj
    return { product, totalIn, totalOut, totalAdj, current, status: stockStatus(current, product.minQty) }
  })
}

/** Báo cáo NXT cho kỳ [from, to] (YYYY-MM-DD, bao gồm 2 đầu). */
export function computeReport(
  products: Product[],
  receipts: Receipt[],
  issues: Issue[],
  from: string,
  to: string,
  adjustments: Adjustment[] = [],
): ReportRow[] {
  const pMap = new Map(products.map((p) => [p.id!, p]))
  const before = (m: Movement) => m.date < from
  const within = (m: Movement) => m.date >= from && m.date <= to
  const inBefore = sumBy(receipts, pMap, before)
  const outBefore = sumBy(issues, pMap, before)
  const inPeriod = sumBy(receipts, pMap, within)
  const outPeriod = sumBy(issues, pMap, within)
  const adjBefore = sumAdj(adjustments, (a) => a.date < from)
  const adjPeriod = sumAdj(adjustments, (a) => a.date >= from && a.date <= to)
  return products.map((product) => {
    const id = product.id!
    const opening = product.openingQty + (inBefore.get(id) ?? 0) - (outBefore.get(id) ?? 0) + (adjBefore.get(id) ?? 0)
    const inQty = inPeriod.get(id) ?? 0
    const outQty = outPeriod.get(id) ?? 0
    const adjQty = adjPeriod.get(id) ?? 0
    return { product, opening, inQty, outQty, adjQty, closing: opening + inQty - outQty + adjQty }
  })
}

/** Kiểm tra một dòng nhập/xuất — giống cột "Kiểm tra" của sheet. Trả về danh sách lỗi. */
export function validateMovement(m: Partial<Movement>, productExists: boolean): string[] {
  const errs: string[] = []
  if (!m.date) errs.push('Thiếu ngày')
  if (!m.productId) errs.push('Chưa chọn hàng')
  else if (!productExists) errs.push('Tên không có trong danh mục')
  if ((m.qty == null || m.qty === 0) && (m.kg == null || m.kg === 0)) errs.push('Nhập Số lượng hoặc Khối lượng')
  if ((m.qty ?? 0) < 0 || (m.kg ?? 0) < 0) errs.push('Số không được âm')
  return errs
}

/** Lý do cập nhật tồn — sửa danh sách tại đây */
export const ADJUST_REASONS = [
  'Khách trả hàng',
  'Kiểm kho – đếm thiếu',
  'Kiểm kho – đếm dư',
  'Hàng hư hỏng / hao hụt',
  'Nhập sai – sửa lại',
  'Khác',
]
