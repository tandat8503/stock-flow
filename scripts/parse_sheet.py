"""Chuyển file xuất từ Google Sheet "Quản lý Nhập Xuất Tồn kho" thành src/data/seed.json.

Cách dùng:
    python3 scripts/parse_sheet.py <file_export.txt|csv-gộp> [src/data/seed.json]

File đầu vào là bản xuất dạng text, mỗi sheet bắt đầu bằng dòng "## Sheet name: <tên>".
Chỉ đọc 3 sheet: "Tồn kho", "Nhập kho", "Xuất kho" (Báo cáo NXT được app tự tính).
"""
import csv
import io
import json
import re
import sys
from fractions import Fraction
from pathlib import Path


def split_sheets(text: str) -> dict[str, list[list[str]]]:
    sheets: dict[str, list[str]] = {}
    current = None
    for line in text.splitlines():
        m = re.match(r"^## Sheet name: (.+)$", line)
        if m:
            current = m.group(1).strip()
            sheets[current] = []
        elif current is not None:
            sheets[current].append(line)
    return {k: list(csv.reader(io.StringIO("\n".join(v)))) for k, v in sheets.items()}


def table(rows: list[list[str]], first_header: str) -> list[list[str]]:
    """Trả về các dòng dữ liệu nằm dưới dòng tiêu đề bắt đầu bằng first_header, tới dòng trống."""
    start = next(i for i, r in enumerate(rows) if r and r[0].strip() == first_header)
    out = []
    for r in rows[start + 1:]:
        if not r or not any(c.strip() for c in r):
            break
        out.append(r)
    return out


def cell(r: list[str], i: int) -> str:
    return r[i].strip() if i < len(r) else ""


def num(s: str) -> float | None:
    """Đọc '4 1/2', '18 2/3', '54,5', '20,' , '20.26'."""
    s = s.strip()
    if not s:
        return None
    m = re.match(r"^(\d+)\s+(\d+)/(\d+)$", s)
    if m:
        return float(int(m.group(1)) + Fraction(int(m.group(2)), int(m.group(3))))
    s = s.replace(",", ".").rstrip(".")
    try:
        return float(s)
    except ValueError:
        return None


def iso(d: str) -> str:
    dd, mm, yyyy = d.split("/")
    return f"{yyyy}-{int(mm):02d}-{int(dd):02d}"


def main() -> None:
    src = Path(sys.argv[1])
    dst = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("src/data/seed.json")
    sheets = split_sheets(src.read_text(encoding="utf-8"))

    products = []
    sheet_check = {}
    for i, r in enumerate(table(sheets["Tồn kho"], "STT")):
        name = cell(r, 1)
        if not name:
            continue
        notes = [n for n in (cell(r, 10), cell(r, 12)) if n]
        products.append({
            "id": i + 1,
            "name": name,
            "group": cell(r, 2),
            "unit": cell(r, 3),
            "openingQty": num(cell(r, 4)) or 0,
            "minQty": num(cell(r, 8)),
            "kgPerUnit": num(cell(r, 11)),
            "note": "; ".join(notes),
            "sortOrder": i + 1,
            "active": True,
        })
        sheet_check[name] = num(cell(r, 7)) or 0

    by_name = {p["name"]: p for p in products}

    def lines(sheet: str, party_col_key: str) -> list[dict]:
        out = []
        for r in table(sheets[sheet], "Ngày"):
            name = cell(r, 1)
            if not cell(r, 0) or not name:
                continue
            if name not in by_name:
                print(f"[cảnh báo] {sheet}: '{name}' không có trong Tồn kho", file=sys.stderr)
                continue
            out.append({
                "date": iso(cell(r, 0)),
                "productId": by_name[name]["id"],
                "qty": num(cell(r, 4)),
                "kg": num(cell(r, 5)),
                party_col_key: cell(r, 6) or None,
                "note": cell(r, 7) or None,
                "createdAt": iso(cell(r, 0)) + "T00:00:00",
            })
        return out

    receipts = lines("Nhập kho", "sourceName")
    issues = lines("Xuất kho", "customer")

    # Đối chiếu tồn tính ra với cột "Tồn hiện tại" của sheet
    for p in products:
        tin = sum(x["qty"] or 0 for x in receipts if x["productId"] == p["id"])
        tout = sum(x["qty"] or 0 for x in issues if x["productId"] == p["id"])
        calc = p["openingQty"] + tin - tout
        if abs(calc - sheet_check[p["name"]]) > 1e-6:
            print(f"[lệch] {p['name']}: app tính {calc:g}, sheet ghi {sheet_check[p['name']]:g}", file=sys.stderr)

    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text(json.dumps({"products": products, "receipts": receipts, "issues": issues},
                              ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Đã ghi {dst}: {len(products)} mặt hàng, {len(receipts)} dòng nhập, {len(issues)} dòng xuất")


if __name__ == "__main__":
    main()
