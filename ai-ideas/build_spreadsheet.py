#!/usr/bin/env python3
"""Regenerate the AI money ideas CSV, workbook, and the page's CSV fallback.

Requires openpyxl. Run from anywhere:

    python3 ai-ideas/build_spreadsheet.py
"""

from __future__ import annotations

import csv
import math
import re
import sys
from datetime import date
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.page import PageMargins

ROOT = Path(__file__).resolve().parent
CSV_PATH = ROOT / "ai-money-ideas.csv"
XLSX_PATH = ROOT / "ai-money-ideas.xlsx"
HTML_PATH = ROOT / "index.html"

COLUMNS = [
    "Date",
    "Idea",
    "Category",
    "Summary",
    "Typical Pay",
    "Links",
    "First Step",
]

# En dashes for ranges and an em dash in the Gumroad summary match the source wording.
IDEAS = [
    {
        "Date": "2026-12-20",
        "Idea": "Paid AI Training & Evaluation (Business & Data Analysts)",
        "Category": "AI Training",
        "Summary": (
            "Get paid hourly by AI labs to write realistic business and analytics "
            "work problems, grade AI responses, and build scoring rubrics."
        ),
        "Typical Pay": (
            "$50\u2013$150+/hr (Mercor business ops ~$60\u2013$85/hr, data analysis "
            "~$70\u2013$95/hr; DataAnnotation up to $50/hr generalist, $150+/hr "
            "technical; micro1 ~$90/hr median)"
        ),
        "Links": [
            "https://www.mercor.com/experts/business-operations/",
            "https://work.mercor.com/explore",
            "https://www.dataannotation.tech/",
            "https://www.micro1.ai/experts",
        ],
        "First Step": (
            "Review open projects on Mercor or prepare carefully for "
            "DataAnnotation's one-shot starter test before applying."
        ),
    },
    {
        "Date": "2026-12-20",
        "Idea": 'Fixed-Price "Spreadsheet to Power BI Dashboard" Package',
        "Category": "Freelance Service",
        "Summary": (
            "Offer a clearly scoped flat-rate dashboard build (such as up to 3 "
            "data sources and 3 report pages), using AI to speed up data cleanup, "
            "DAX formulas, and documentation."
        ),
        "Typical Pay": (
            "$100\u2013$2,000+ per project (starter builds commonly $500\u2013$2,000; "
            "smaller Upwork jobs start around $100)"
        ),
        "Links": [
            "https://www.upwork.com/hire/microsoft-power-bi-freelancers/",
            "https://help.contra.com/en/articles/12642699-fees-on-contra-for-independents",
        ],
        "First Step": "Define a fixed-scope 3-page package and draft a listing for Upwork or Contra.",
    },
    {
        "Date": "2026-12-20",
        "Idea": "Niche Power BI Templates on Gumroad",
        "Category": "Digital Products",
        "Summary": (
            "Build ready-made .pbix dashboards with sample Excel data\u2014such as a "
            "gig-driver mileage and expense tracker or small-business KPI pack\u2014and "
            "sell them as digital downloads."
        ),
        "Typical Pay": (
            "$9\u2013$99 per template (variable; Gumroad takes 10% + $0.50 on direct "
            "sales, 30% via Discover)"
        ),
        "Links": [
            "https://gumroad.com/pricing",
            "https://datadrivendashboards.gumroad.com/l/ondtph",
            "https://jentindle.gumroad.com/l/mfpropertymanagerpbi",
        ],
        "First Step": "Pick one niche, build a clean .pbix template with sample data, and draft the Gumroad listing.",
    },
    {
        "Date": "2026-12-20",
        "Idea": "Paid Professional & AI-Evaluation Research Studies (Respondent)",
        "Category": "Paid Research",
        "Summary": (
            "Join paid interviews and short tasks for data analysts, Power BI users, "
            "AI-tool users, gig workers, and small-business owners, including AI "
            "training and evaluation studies."
        ),
        "Typical Pay": (
            "$40\u2013$250 per 30\u201390 min interview, $5\u2013$25 for short tasks "
            "(5% fee, $1 min; typically 1\u20133 invites/month)"
        ),
        "Links": [
            "https://www.respondent.io/become-a-participant",
            "https://help.respondent.io/en/articles/12552545-earning-with-respondent-what-to-expect",
        ],
        "First Step": (
            "Complete a detailed participant profile covering analytics, AI tools, "
            "and small-business or gig experience."
        ),
    },
    {
        "Date": "2026-12-20",
        "Idea": "Fixed-Price AI Readiness & Reporting Audit for Small Businesses",
        "Category": "Consulting",
        "Summary": (
            "Review how a small business handles spreadsheets, reporting, and "
            "repetitive admin work, then deliver a short written roadmap showing "
            "where AI tools and a dashboard save hours each week."
        ),
        "Typical Pay": (
            "$300\u2013$1,500 per written audit (starting toward the lower end without reviews)"
        ),
        "Links": [
            "https://spearworksai.com/pricing",
        ],
        "First Step": "Draft a one-page offer sheet with clear scope, deliverables, and starter pricing.",
    },
]

WIDTHS = {
    "Date": 16,
    "Idea": 40,
    "Category": 20,
    "Summary": 54,
    "Typical Pay": 46,
    "Links": 64,
    "First Step": 44,
}

NAVY = "FF0B1B3A"
ORANGE = "FFFF7A1A"
WHITE = "FFFFFFFF"
INK = "FF0B1B3A"
LINK_BLUE = "FF0563C1"
LINE = "FFE2E8F4"
ZEBRA = ("FFFFFFFF", "FFF4F6FB")


def csv_text() -> str:
    """UTF-8 CSV with a BOM and CRLF so Excel opens the punctuation correctly."""
    from io import StringIO

    buffer = StringIO(newline="")
    writer = csv.writer(buffer, lineterminator="\r\n", quoting=csv.QUOTE_MINIMAL)
    writer.writerow(COLUMNS)
    for idea in IDEAS:
        writer.writerow(
            [
                idea["Date"],
                idea["Idea"],
                idea["Category"],
                idea["Summary"],
                idea["Typical Pay"],
                " | ".join(idea["Links"]),
                idea["First Step"],
            ]
        )
    return buffer.getvalue()


def write_csv() -> str:
    text = csv_text()
    CSV_PATH.write_bytes(text.encode("utf-8-sig"))
    return text


def sheet_rows():
    """One worksheet row per URL. Excel allows a single hyperlink on a cell."""
    for index, idea in enumerate(IDEAS):
        year, month, day = (int(part) for part in idea["Date"].split("-"))
        recorded = date(year, month, day)
        for link_index, link in enumerate(idea["Links"]):
            first = link_index == 0
            yield {
                "group": index,
                "group_start": first,
                "Date": recorded,
                "Idea": idea["Idea"],
                "Category": idea["Category"],
                "Summary": idea["Summary"] if first else "",
                "Typical Pay": idea["Typical Pay"] if first else "",
                "Links": link,
                "First Step": idea["First Step"] if first else "",
            }


def display_text(value) -> str:
    if isinstance(value, date):
        return value.isoformat()
    return "" if value is None else str(value)


def text_lines(text: str, width: float) -> int:
    # Stay under the real column width so wrapped text is not clipped in Excel.
    usable = max(8, int(round(width * 0.78)))
    lines = 0
    for para in (text or "").split("\n"):
        if not para:
            lines += 1
            continue
        current = 0
        wrapped = 0
        for word in para.split(" "):
            extra = len(word) if current == 0 else len(word) + 1
            if current and current + extra > usable:
                wrapped += 1
                current = 0
                extra = len(word)
            if len(word) > usable:
                wrapped += math.ceil(len(word) / usable)
                current = 0
            else:
                current += extra
        if current:
            wrapped += 1
        lines += max(1, wrapped)
    return max(1, lines)


def write_xlsx() -> None:
    wb = Workbook()
    ws = wb.active
    ws.title = "AI Money Ideas"

    header_font = Font(name="Calibri", bold=True, color=WHITE, size=12)
    header_fill = PatternFill("solid", fgColor=NAVY)
    header_align = Alignment(wrap_text=True, vertical="center", horizontal="center")
    thin = Side(style="thin", color=LINE)
    header_border = Border(
        left=Side(style="thin", color=NAVY),
        right=Side(style="thin", color=NAVY),
        top=Side(style="thin", color=NAVY),
        bottom=Side(style="medium", color=ORANGE),
    )
    body_font = Font(name="Calibri", size=11, color=INK)
    link_font = Font(name="Calibri", size=11, color=LINK_BLUE, underline="single")
    body_align = Alignment(wrap_text=True, vertical="top", horizontal="left")
    date_align = Alignment(wrap_text=True, vertical="top", horizontal="center")

    for col, name in enumerate(COLUMNS, start=1):
        cell = ws.cell(1, col, name)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = header_align
        cell.border = header_border
        ws.column_dimensions[get_column_letter(col)].width = WIDTHS[name]

    ws.row_dimensions[1].height = 32
    ws.freeze_panes = "A2"
    ws.sheet_view.showGridLines = False
    ws.sheet_view.zoomScale = 110
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.page_setup.paperSize = ws.PAPERSIZE_TABLOID
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.print_title_rows = "1:1"
    ws.page_setup.horizontalCentered = True
    ws.page_margins = PageMargins(left=0.5, right=0.5, top=0.6, bottom=0.6, header=0.25, footer=0.25)
    ws.sheet_properties.tabColor = ORANGE
    ws.oddHeader.left.text = "AI Money Ideas"
    ws.oddFooter.left.text = "Typical pay is a published range and will vary."
    ws["F1"].comment = Comment(
        "Each URL is on its own row so it can be clicked. Rows for the same idea share a color. The full summary, pay, and first step are on the first row of each idea.",
        "AI Money Ideas",
        width=280,
        height=70,
    )

    data_rows = list(sheet_rows())
    for offset, record in enumerate(data_rows):
        row_number = offset + 2
        fill = PatternFill("solid", fgColor=ZEBRA[record["group"] % 2])
        top = Side(style="medium", color=ORANGE) if record["group_start"] else thin
        border = Border(left=thin, right=thin, top=top, bottom=thin)
        lines = 1
        for col, name in enumerate(COLUMNS, start=1):
            value = record[name]
            cell = ws.cell(row_number, col, value)
            cell.fill = fill
            cell.border = border
            cell.alignment = date_align if name == "Date" else body_align
            if name == "Date":
                cell.number_format = "YYYY-MM-DD"
                cell.font = body_font
            elif name == "Links":
                cell.hyperlink = record["Links"]
                cell.font = link_font
            else:
                cell.font = body_font
            lines = max(lines, text_lines(display_text(value), WIDTHS[name]))
        ws.row_dimensions[row_number].height = max(24, lines * 18 + 14)

    last_col = get_column_letter(len(COLUMNS))
    ws.auto_filter.ref = f"A1:{last_col}{1 + len(data_rows)}"
    wb.properties.title = "AI Money Ideas"
    wb.save(XLSX_PATH)


def inject_fallback(csv_body: str) -> None:
    html = HTML_PATH.read_text(encoding="utf-8")
    if "</script" in csv_body.lower():
        raise SystemExit("CSV contains a script end tag and cannot be embedded.")
    pattern = re.compile(
        r'(<script type="text/csv" id="ideas-fallback">)(.*?)(</script>)',
        re.DOTALL,
    )
    if not pattern.search(html):
        raise SystemExit("index.html is missing the ideas-fallback script.")
    replacement = "\\1\n" + csv_body.replace("\\", "\\\\") + "\\3"
    # re.sub interprets backslashes in the replacement. Embed by function instead.
    updated, count = pattern.subn(lambda match: match.group(1) + "\n" + csv_body + match.group(3), html, count=1)
    if count != 1:
        raise SystemExit("Could not update the CSV fallback in index.html.")
    HTML_PATH.write_text(updated, encoding="utf-8")


def verify() -> None:
    raw = CSV_PATH.read_bytes()
    if not raw.startswith(b"\xef\xbb\xbf"):
        raise SystemExit("CSV is missing a UTF-8 BOM.")
    text = raw.decode("utf-8-sig")
    if "\r\n" not in text:
        raise SystemExit("CSV should use CRLF line endings.")
    rows = list(csv.reader(text.splitlines()))
    if rows[0] != COLUMNS:
        raise SystemExit(f"Unexpected CSV header: {rows[0]!r}")
    if len(rows) != 1 + len(IDEAS):
        raise SystemExit(f"Expected {len(IDEAS)} CSV data rows, found {len(rows) - 1}.")
    for idea, row in zip(IDEAS, rows[1:]):
        if row[0] != idea["Date"] or row[1] != idea["Idea"] or row[2] != idea["Category"]:
            raise SystemExit(f"CSV row does not match source data: {row[1]!r}")
        if row[3] != idea["Summary"] or row[4] != idea["Typical Pay"] or row[6] != idea["First Step"]:
            raise SystemExit(f"CSV text does not match source data for {idea['Idea']!r}")
        if row[5] != " | ".join(idea["Links"]):
            raise SystemExit(f"CSV links do not match source data for {idea['Idea']!r}")

    wb = load_workbook(XLSX_PATH)
    if wb.sheetnames != ["AI Money Ideas"]:
        raise SystemExit(f"Unexpected sheets: {wb.sheetnames!r}")
    ws = wb["AI Money Ideas"]
    if ws.freeze_panes != "A2":
        raise SystemExit(f"Expected frozen header, found {ws.freeze_panes!r}")
    expected_ref = f"A1:G{1 + sum(len(idea['Links']) for idea in IDEAS)}"
    if ws.auto_filter.ref != expected_ref:
        raise SystemExit(f"Unexpected auto filter {ws.auto_filter.ref!r}")
    for col, name in enumerate(COLUMNS, start=1):
        cell = ws.cell(1, col)
        if cell.value != name or not cell.font.bold or not cell.alignment.wrap_text:
            raise SystemExit(f"Header cell {name!r} is not bold, wrapped, and labeled.")
        if ws.column_dimensions[get_column_letter(col)].width < 12:
            raise SystemExit(f"Column {name!r} is too narrow.")
    targets = []
    for row in ws.iter_rows(min_row=2, max_col=7):
        for cell in row:
            if not cell.alignment.wrap_text:
                raise SystemExit(f"{cell.coordinate} is missing wrapped text.")
        link_cell = row[5]
        if not link_cell.hyperlink or not link_cell.hyperlink.target:
            raise SystemExit(f"{link_cell.coordinate} is missing a hyperlink.")
        if link_cell.value != link_cell.hyperlink.target:
            raise SystemExit(f"{link_cell.coordinate} display text does not match its hyperlink.")
        if link_cell.font.underline != "single":
            raise SystemExit(f"{link_cell.coordinate} is not underlined.")
        targets.append(link_cell.hyperlink.target)
    expected_targets = [link for idea in IDEAS for link in idea["Links"]]
    if targets != expected_targets:
        raise SystemExit("Workbook hyperlinks do not match the source URLs.")
    joined = "\n".join("" if cell.value is None else str(cell.value) for row in ws.iter_rows(min_row=2) for cell in row)
    for idea in IDEAS:
        for field in ("Idea", "Category", "Summary", "Typical Pay", "First Step"):
            if idea[field] not in joined:
                raise SystemExit(f"Workbook is missing {field} for {idea['Idea']!r}")

    html = HTML_PATH.read_text(encoding="utf-8")
    match = re.search(
        r'<script type="text/csv" id="ideas-fallback">(.*?)</script>',
        html,
        re.DOTALL,
    )
    if not match:
        raise SystemExit("HTML is missing the CSV fallback.")
    fallback_rows = list(csv.reader(match.group(1).lstrip("\n").splitlines()))
    if fallback_rows[0] != COLUMNS or fallback_rows[1:] != rows[1:]:
        raise SystemExit("HTML fallback CSV does not match ai-money-ideas.csv.")
    private = re.search(r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}", html + text + joined)
    if private:
        raise SystemExit(f"Found an email address in the public files: {private.group(0)}")
    print(f"CSV rows: {len(rows) - 1}")
    print(f"XLSX hyperlinks: {len(targets)}")
    print(f"Sheet: {ws.title}; freeze: {ws.freeze_panes}; filter: {ws.auto_filter.ref}")


def main() -> None:
    body = write_csv()
    write_xlsx()
    inject_fallback(body)
    verify()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:  # noqa: BLE001 — surface generator failures clearly.
        print(exc, file=sys.stderr)
        raise
