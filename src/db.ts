import Dexie, { type EntityTable } from 'dexie'
import type { Adjustment, Issue, Order, Product, Receipt } from './types'
import seed from './data/seed.json'

/**
 * Lưu trữ cục bộ bằng IndexedDB (chạy offline trên máy tính và iPhone).
 * Lưu ý: mỗi thiết bị/trình duyệt có dữ liệu riêng. Khi cần đồng bộ nhiều máy,
 * thay lớp này bằng API backend (giữ nguyên chữ ký các hàm trong src/lib/repo.ts, các trang không cần sửa).
 */
export class StockDB extends Dexie {
  products!: EntityTable<Product, 'id'>
  receipts!: EntityTable<Receipt, 'id'>
  issues!: EntityTable<Issue, 'id'>
  orders!: EntityTable<Order, 'id'>
  adjustments!: EntityTable<Adjustment, 'id'>

  constructor() {
    super('stock-flow')
    this.version(1).stores({
      products: '++id, &name, group, active, sortOrder',
      receipts: '++id, date, productId',
      issues: '++id, date, productId',
    })
    // v2: lưu các đơn đã lên (mục Lên đơn)
    this.version(2).stores({ orders: '++id, date, customer' })
    // v3: lịch sử cập nhật tồn (kiểm kho, khách trả…)
    this.version(3).stores({ adjustments: '++id, date, productId' })
    this.on('populate', (tx) => {
      tx.table('products').bulkAdd(seed.products)
      tx.table('receipts').bulkAdd(seed.receipts)
      tx.table('issues').bulkAdd(seed.issues)
    })
  }
}

export const db = new StockDB()

export interface Backup {
  version: 1
  exportedAt: string
  products: Product[]
  receipts: Receipt[]
  issues: Issue[]
  orders?: Order[]
  adjustments?: Adjustment[]
}

export async function exportBackup(): Promise<Backup> {
  const [products, receipts, issues, orders, adjustments] = await Promise.all([
    db.products.toArray(),
    db.receipts.toArray(),
    db.issues.toArray(),
    db.orders.toArray(),
    db.adjustments.toArray(),
  ])
  return { version: 1, exportedAt: new Date().toISOString(), products, receipts, issues, orders, adjustments }
}

export async function restoreBackup(data: Pick<Backup, 'products' | 'receipts' | 'issues' | 'orders' | 'adjustments'>) {
  await db.transaction('rw', [db.products, db.receipts, db.issues, db.orders, db.adjustments], async () => {
    await Promise.all([db.products.clear(), db.receipts.clear(), db.issues.clear(), db.orders.clear(), db.adjustments.clear()])
    await db.orders.bulkAdd(data.orders ?? [])
    await db.adjustments.bulkAdd(data.adjustments ?? [])
    await db.products.bulkAdd(data.products)
    await db.receipts.bulkAdd(data.receipts)
    await db.issues.bulkAdd(data.issues)
  })
}

export async function resetToSeed() {
  await restoreBackup(seed as Backup)
}
