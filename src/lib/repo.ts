/**
 * Lớp truy cập dữ liệu. Các trang chỉ gọi hàm ở đây, không đụng trực tiếp vào db,
 * để sau này có thể thay IndexedDB bằng API backend (FastAPI, Supabase…).
 */
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import type { Adjustment, Issue, MovementKind, Order, Product, Receipt } from '../types'
import { computeStock } from './stock'

const table = (kind: MovementKind) => (kind === 'receipt' ? db.receipts : db.issues)

// ---- Đọc (tự cập nhật khi dữ liệu đổi) ----

export function useProducts(includeInactive = false) {
  return useLiveQuery(async () => {
    const all = await db.products.orderBy('sortOrder').toArray()
    return includeInactive ? all : all.filter((p) => p.active)
  }, [includeInactive])
}

export function useAllMovements() {
  return useLiveQuery(async () => {
    const [receipts, issues, adjustments] = await Promise.all([db.receipts.toArray(), db.issues.toArray(), db.adjustments.toArray()])
    return { receipts, issues, adjustments }
  })
}

export function useStock() {
  return useLiveQuery(async () => {
    const [products, receipts, issues, adjustments] = await Promise.all([
      db.products.orderBy('sortOrder').toArray(),
      db.receipts.toArray(),
      db.issues.toArray(),
      db.adjustments.toArray(),
    ])
    return computeStock(products.filter((p) => p.active), receipts, issues, adjustments)
  })
}

export function useMovements(kind: MovementKind, from: string, to: string) {
  return useLiveQuery(
    () =>
      table(kind)
        .where('date')
        .between(from, to, true, true)
        .toArray()
        .then((rows) => rows.sort((a, b) => b.date.localeCompare(a.date) || (b.id ?? 0) - (a.id ?? 0))),
    [kind, from, to],
  ) as (Receipt | Issue)[] | undefined
}

// ---- Ghi ----

export async function saveMovement(kind: MovementKind, m: Receipt | Issue) {
  const t = table(kind)
  if (m.id) await t.put(m as never)
  else await t.add({ ...m, createdAt: new Date().toISOString() } as never)
}

export async function deleteMovement(kind: MovementKind, id: number) {
  await table(kind).delete(id)
}

export async function saveProduct(p: Product) {
  if (p.id) return db.products.put(p)
  const last = await db.products.orderBy('sortOrder').last()
  return db.products.add({ ...p, sortOrder: (last?.sortOrder ?? 0) + 1 })
}

/** Xoá mặt hàng: nếu đã có phát sinh nhập/xuất thì chỉ ẩn (active=false). */
export async function removeProduct(id: number): Promise<'deleted' | 'hidden'> {
  const used = (await db.receipts.where('productId').equals(id).count()) + (await db.issues.where('productId').equals(id).count())
  if (used > 0) {
    await db.products.update(id, { active: false })
    return 'hidden'
  }
  await db.products.delete(id)
  return 'deleted'
}

// ---- Đơn hàng (mục Lên đơn) ----

export function useOrders(limit = 30) {
  return useLiveQuery(() => db.orders.orderBy('id').reverse().limit(limit).toArray(), [limit])
}

/**
 * Lưu đơn và tạo dòng Xuất kho cho các dòng deducted=true (Quận 6) trong cùng 1 giao dịch.
 * Trả về id đơn.
 */
export async function saveOrderAndDeduct(order: Order): Promise<number> {
  return db.transaction('rw', db.orders, db.issues, async () => {
    const orderId = (await db.orders.add({ ...order, lines: [] })) as number
    const lines = []
    for (const l of order.lines) {
      let issueId: number | null = null
      if (l.deducted && l.productId) {
        issueId = (await db.issues.add({
          date: order.date,
          productId: l.productId,
          qty: l.qty,
          kg: l.kgPerUnit != null && l.qty != null ? Math.round(l.kgPerUnit * l.qty * 100) / 100 : null,
          customer: order.customer || null,
          note: `Đơn #${orderId}${l.warehouse ? ' – ' + l.warehouse : ''}`,
          createdAt: new Date().toISOString(),
        })) as number
      }
      lines.push({ ...l, issueId })
    }
    await db.orders.update(orderId, { lines })
    return orderId
  })
}

/** Xoá đơn và xoá luôn các dòng Xuất kho do đơn tạo (hoàn lại tồn). */
export async function deleteOrder(id: number) {
  await db.transaction('rw', db.orders, db.issues, async () => {
    const o = await db.orders.get(id)
    const ids = (o?.lines ?? []).map((l) => l.issueId).filter((x): x is number => x != null)
    await db.issues.bulkDelete(ids)
    await db.orders.delete(id)
  })
}

// ---- Cập nhật tồn (điều chỉnh) ----

/** Lịch sử cập nhật tồn, mới nhất trước. productId: chỉ lấy của 1 mặt hàng. */
export function useAdjustments(productId?: number | null, limit = 100) {
  return useLiveQuery(async () => {
    const rows = productId
      ? await db.adjustments.where('productId').equals(productId).toArray()
      : await db.adjustments.toArray()
    return rows.sort((a, b) => b.date.localeCompare(a.date) || (b.id ?? 0) - (a.id ?? 0)).slice(0, limit)
  }, [productId, limit])
}

export async function saveAdjustment(a: Adjustment) {
  return db.adjustments.add({ ...a, createdAt: new Date().toISOString() })
}

export async function deleteAdjustment(id: number) {
  await db.adjustments.delete(id)
}
