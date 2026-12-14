const FRACTIONS: [number, string][] = [
  [1 / 2, '1/2'],
  [1 / 3, '1/3'],
  [2 / 3, '2/3'],
  [1 / 4, '1/4'],
  [3 / 4, '3/4'],
]

/** Hiển thị số lượng: 4.5 → "4 1/2", 18.666… → "18 2/3", 20.26 → "20,26". */
export function fmtQty(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return ''
  const sign = n < 0 ? '−' : ''
  const a = Math.abs(n)
  const whole = Math.floor(a + 1e-9)
  const frac = a - whole
  if (frac < 1e-6) return sign + whole.toLocaleString('vi-VN')
  for (const [v, s] of FRACTIONS) {
    if (Math.abs(frac - v) < 1e-4) return sign + (whole ? `${whole.toLocaleString('vi-VN')} ${s}` : s)
  }
  return sign + a.toLocaleString('vi-VN', { maximumFractionDigits: 2 })
}

export function fmtKg(n: number | null | undefined): string {
  if (n == null) return ''
  return n.toLocaleString('vi-VN', { maximumFractionDigits: 2 })
}

/** Đọc số người dùng gõ: "4 1/2", "1/2", "54,5", "54.5". Trả null nếu trống/không hợp lệ. */
export function parseQty(input: string): number | null {
  const s = input.trim()
  if (!s) return null
  let m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/)
  if (m) return +m[1] + +m[2] / +m[3]
  m = s.match(/^(\d+)\/(\d+)$/)
  if (m) return +m[1] / +m[2]
  const v = Number(s.replace(',', '.'))
  return Number.isFinite(v) ? v : null
}

/** YYYY-MM-DD → dd/mm/yyyy */
export function fmtDate(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

export function todayISO(): string {
  const d = new Date()
  const off = d.getTimezoneOffset()
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10)
}

export function monthRange(date = new Date()): [string, string] {
  const y = date.getFullYear()
  const m = date.getMonth()
  const pad = (n: number) => String(n).padStart(2, '0')
  const last = new Date(y, m + 1, 0).getDate()
  return [`${y}-${pad(m + 1)}-01`, `${y}-${pad(m + 1)}-${pad(last)}`]
}

/** So khớp không dấu: "tan den" khớp "Tán đen". */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
}
