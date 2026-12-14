# Stock Flow — Quản lý Nhập – Xuất – Tồn (PWA)

Web app chạy trên máy tính và iPhone (cài như app qua Safari → Chia sẻ → Thêm vào MH chính), dùng được khi mất mạng.

## Chạy

```bash
npm install
npm run dev        # http://localhost:5173 — mở trên iPhone bằng http://<IP-máy-Mac>:5173 cùng Wi-Fi
npm run build && npm run preview   # bản build có service worker (PWA)
```

> Cài lên màn hình chính iPhone và chạy offline cần **HTTPS** — deploy thư mục `dist/` lên Vercel/Netlify/Cloudflare Pages
> (đều miễn phí). Khi chạy qua `http://<IP>` thì chỉ dùng được như web thường.

## Cấu trúc

```
src/
  types.ts            Kiểu dữ liệu: Product (mặt hàng), Receipt (nhập), Issue (xuất)
  db.ts               IndexedDB (Dexie) + nạp dữ liệu gốc lần đầu + sao lưu/khôi phục
  data/seed.json      Dữ liệu chuyển từ Google Sheet (99 mặt hàng, 27 dòng nhập, 175 dòng xuất)
  lib/stock.ts        ★ LOGIC NGHIỆP VỤ: tính tồn, trạng thái, báo cáo NXT, kiểm tra phiếu
  lib/repo.ts         Lớp truy cập dữ liệu (hooks đọc + hàm ghi) — thay bằng API backend tại đây
  lib/format.ts       Hiển thị phân số (4 1/2), số kiểu VN, ngày dd/mm/yyyy, tìm không dấu
  components/ui.tsx   Modal, ô chọn hàng có tìm kiếm, badge…
  components/QuickEntry.tsx  Bảng nhập nhanh kiểu Excel cho Nhập/Xuất kho (máy tính) — phím tắt ghi ở đầu file
  lib/invoice.ts      Mẫu tin nhắn Lên đơn (khách hàng / kho / kế toán) — sửa mẫu tại đây
  pages/              Tồn kho · Nhập kho · Xuất kho · Lên đơn · Báo cáo NXT · Mặt hàng · Cài đặt
scripts/parse_sheet.py  Chuyển bản xuất Google Sheet → src/data/seed.json (kèm đối chiếu tồn)
```

## Quy tắc đang áp dụng (giống file Sheet)

- Tồn hiện tại = Tồn đầu kỳ + Tổng nhập − Tổng xuất (theo cột Số lượng).
- Dòng xuất **chỉ có kg** (không có số lượng) → không trừ vào tồn. Đổi ở `countedQty()` trong `lib/stock.ts`.
- Trạng thái: ≤ 0 Hết hàng · ≤ Tồn tối thiểu Sắp hết · còn lại Còn hàng.
- Mặt hàng đã có phiếu thì không xoá được, chỉ ẩn.
- **Lên đơn → Lưu đơn & trừ kho:** dòng có Kho xuất = Quận 6 (gõ "q6", "quan 6" cũng được) tự tạo dòng Xuất kho và trừ tồn;
  kho khác (Quận 8…) chỉ ghi chú trong đơn. Danh sách kho được trừ: `DEDUCT_WAREHOUSES` trong `lib/invoice.ts`.
  Xoá đơn ở mục "Đơn đã lưu" sẽ xoá luôn các dòng xuất đã tạo (hoàn lại tồn).

- **Cập nhật tồn** (trang Tồn kho): nhập số đếm thực tế hoặc cộng/trừ, chọn lý do (khách trả, kiểm kho đếm thiếu/dư…).
  Mỗi lần là 1 dòng điều chỉnh riêng (bảng `adjustments`), không sửa phiếu cũ; xoá được để hoàn tác.
  Tồn = Đầu kỳ + Nhập − Xuất + Điều chỉnh. Danh sách lý do: `ADJUST_REASONS` trong `lib/stock.ts`.

## Chỗ để bổ sung logic

- `lib/stock.ts → countedQty()` — quy đổi kg → bao/thùng theo `kgPerUnit`.
- `pages/Movements.tsx → submit()` (đánh dấu `TODO logic`) — chặn xuất vượt tồn, khoá phiếu cũ…
- `lib/repo.ts` — chuyển sang backend để đồng bộ giữa máy tính và iPhone.

## Lưu ý dữ liệu

- Dữ liệu lưu trên từng thiết bị (IndexedDB). Máy tính và iPhone **không tự đồng bộ** — dùng Cài đặt → Tải file sao lưu / Khôi phục để chuyển.
- Khi chuyển từ Sheet có 1 chỗ lệch: **LĐ Gai 8** — nhập 3, xuất 0 (chỉ xuất 140 kg) → app tính tồn 3, sheet ghi 0.
