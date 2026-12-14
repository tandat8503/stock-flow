/** Mặt hàng — tương ứng sheet "Tồn kho" */
export interface Product {
  id?: number
  name: string
  group: string
  unit: string // bao, thùng...
  openingQty: number // Tồn đầu kỳ
  minQty: number | null // Tồn tối thiểu
  kgPerUnit: number | null // Số kg / 1 đơn vị
  note: string
  sortOrder: number
  active: boolean
}

/** Một dòng nhập hoặc xuất kho — tương ứng sheet "Nhập kho" / "Xuất kho" */
export interface Movement {
  id?: number
  date: string // YYYY-MM-DD
  productId: number
  qty: number | null // Số lượng theo ĐVT
  kg: number | null // Khối lượng (kg)
  note: string | null
  createdAt: string
}

export interface Receipt extends Movement {
  sourceName: string | null // Tên trên phiếu nhập (DAN m8, TAN m18 xi…)
}

export interface Issue extends Movement {
  customer: string | null // Khách hàng / Nơi nhận
}

export type MovementKind = 'receipt' | 'issue'

/** Cập nhật tồn thủ công (khách trả hàng, kiểm kho đếm thiếu/dư…) — lưu lại lý do */
export interface Adjustment {
  id?: number
  date: string // YYYY-MM-DD
  productId: number
  delta: number // + tăng tồn, − giảm tồn
  beforeQty: number // tồn app đang tính lúc cập nhật
  afterQty: number // tồn sau cập nhật
  reason: string // Khách trả hàng / Kiểm kho đếm thiếu / …
  note: string | null
  createdAt: string
}

export type StockStatus = 'ok' | 'low' | 'out'

export interface StockRow {
  product: Product
  totalIn: number
  totalOut: number
  totalAdj: number // tổng điều chỉnh (cập nhật tồn)
  current: number
  status: StockStatus
}

export interface ReportRow {
  product: Product
  opening: number
  inQty: number
  outQty: number
  adjQty: number
  closing: number
}

/** Một dòng trong đơn đã lưu (mục Lên đơn) */
export interface OrderLineRecord {
  name: string
  shortName: string
  kgPerUnit: number | null
  qty: number | null
  unit: string
  warehouse: string
  price: number | null
  productId: number | null // mặt hàng trong danh mục (nếu có)
  deducted: boolean // true = đã tạo phiếu xuất, trừ tồn (Quận 6)
  issueId: number | null // id dòng Xuất kho đã tạo
}

/** Đơn đã lên — Quận 6 tự trừ kho, kho khác chỉ ghi chú */
export interface Order {
  id?: number
  date: string // YYYY-MM-DD
  customer: string
  lines: OrderLineRecord[]
  taxNote: string
  createdAt: string
}
