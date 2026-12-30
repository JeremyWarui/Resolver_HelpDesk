"""The pieces a PDF report is built from: text styles, tables, tiles, the letterhead and the page footer."""

from functools import partial
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.graphics.charts.barcharts import VerticalBarChart
from reportlab.graphics.charts.legends import Legend
from reportlab.graphics.shapes import Drawing
from reportlab.lib.colors import HexColor, linearlyInterpolatedColor
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import (
    CondPageBreak, Flowable, Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle,
)

from . import report_format as fmt

# Printed at the top left of every PDF when the file is there.
LOGO = Path(__file__).resolve().parent / "assets" / "ksg-logo.png"

# Who signs every report, in order: (step, office).
SIGNATORIES = [
    ("Prepared by", "Head of Section (HOS), Maintenance"),
    ("Approved by", "Head of Department (HOD), Administration"),
]

BROWN, LIME, BAND, HEAD, HEAD_LINE, INK, MUTED = (
    HexColor(f"#{code}")
    for code in (fmt.KSG_BROWN, fmt.KSG_LIME, fmt.KSG_BAND, fmt.KSG_HEAD, fmt.KSG_HEAD_LINE, fmt.INK, fmt.MUTED)
)
GRID = HexColor("#D4D4D4")
GREEN, AMBER, RED = HexColor("#5C9E4E"), HexColor("#E3B023"), HexColor("#C0282D")

# A pill's (text, fill) colours.
PILL_TONES = {
    "green": ("#1E6B2E", "#DCEFD9"),
    "amber": ("#8A5A00", "#FCEFC7"),
    "red": ("#A3161B", "#F8D7D7"),
    "blue": ("#1E4E8C", "#DCE8F7"),
    "grey": ("#4A4A4A", "#E9E9E9"),
}

MARGIN = 18 * mm
PAGE_WIDTH = A4[0] - 2 * MARGIN
# Room a heading needs below it, with a few rows, before it starts a new page instead.
START_ROOM = 35 * mm


# ─── Text ───────────────────────────────────────────────────────────────────


def _style(name, size=10, leading=13, font="Times-Roman", **options):
    return ParagraphStyle(name, fontName=font, fontSize=size, leading=leading, **{"textColor": INK, **options})


BODY = _style("body", alignment=TA_JUSTIFY)
SUBHEADING = _style("subheading", 9.5, 12, "Times-Bold")
NOTE = _style("note", 8.3, 10.5, "Times-Italic", textColor=MUTED)
CELL = _style("cell", 9.3, 11.3)
LABEL = _style("label", 9, 11, "Times-Bold")
HEAD_LEFT = _style("head-left", 9.3, 11, "Times-Bold")
HEAD_RIGHT = _style("head-right", 9.3, 11, "Times-Bold", alignment=TA_RIGHT)
SECTION = _style("section", 11.5, 14, "Times-Bold")
LETTERHEAD = _style("letterhead", 15, 18, "Times-Bold")
UNIT = _style("unit", 10.5, textColor=MUTED)
TITLE = _style("title", 15, 19, "Times-Bold", alignment=TA_CENTER)
SUBTITLE = _style("subtitle", 10.5, 14, "Times-Italic", alignment=TA_CENTER)
AS_AT = _style("as-at", 8.5, 11, "Times-Italic", alignment=TA_CENTER, textColor=MUTED)
TILE_NUMBER = _style("tile-number", 17, 20, "Times-Bold", alignment=TA_CENTER)
TILE_LABEL = _style("tile-label", 7.8, 9.5, alignment=TA_CENTER, textColor=MUTED)
BOX_LABEL = _style("box-label", 7.3, 9, textColor=MUTED)
BOX_VALUE = _style("box-value", 10.5, 13, "Times-Bold")
BOX_NOTE = _style("box-note", 8, 10, "Times-Italic", textColor=MUTED)
PLACEHOLDER = _style("placeholder", 9.3, 11.3, textColor=MUTED)


def text(words, style=BODY, *, bold=False, colour=None):
    """A paragraph of plain words: a "<" or "&" in them prints as typed."""
    markup = escape(str(words))
    if bold:
        markup = f"<b>{markup}</b>"
    if colour:
        markup = f"<font color='{colour}'>{markup}</font>"
    return Paragraph(markup, style)


def space(height):
    """A gap of `height` millimetres."""
    return Spacer(1, height * mm)


# ─── Sections ───────────────────────────────────────────────────────────────


def section(number, title, *content):
    """A numbered section that runs on across pages; its band never sits alone at the foot of one."""
    return [space(5), CondPageBreak(START_ROOM), _band(number, title), space(2.5), *content]


def whole_section(number, title, *content):
    """A numbered section kept on one page."""
    return [space(5), KeepTogether([_band(number, title), space(2.5), *content])]


def subsection(heading, table, intro="", note=""):
    """A sub-heading and its table, which runs on across pages; the heading never ends a page."""
    return [space(3), CondPageBreak(START_ROOM), *captioned(heading, table, intro, note)]


def whole_subsection(heading, content, intro):
    """A sub-heading and its content, kept on one page."""
    return [space(3), KeepTogether([text(heading, SUBHEADING), text(intro, NOTE), *content])]


def captioned(heading, table, intro="", note=""):
    """A table under its heading, with an `intro` line above it and a `note` below it when given."""
    return [
        text(heading, SUBHEADING), *([text(intro, NOTE)] if intro else []), space(1.5), table,
        *(note_below(note) if note else []),
    ]


def note_below(words):
    """A small grey note under a table."""
    return [space(1.5), text(words, NOTE)]


def _band(number, title):
    """A section's heading on pale olive, with a brown edge."""
    band = Table([[text(f"{number}. {title.upper()}", SECTION)]], colWidths=[PAGE_WIDTH])
    band.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), BAND),
        ("LINEBEFORE", (0, 0), (0, 0), 3.5, BROWN, 0),
        ("LEFTPADDING", (0, 0), (-1, -1), 9),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ]))
    return band


# ─── Tables ─────────────────────────────────────────────────────────────────

# How every table of figures sets its cells.
CELL_STYLE = [
    ("FONTNAME", (0, 0), (-1, -1), "Times-Roman"),
    ("FONTSIZE", (0, 0), (-1, -1), 9.3),
    ("TEXTCOLOR", (0, 0), (-1, -1), INK),
    ("ALIGN", (0, 0), (-1, -1), "RIGHT"),
    ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ("TOPPADDING", (0, 0), (-1, -1), 4),
    ("BOTTOMPADDING", (0, 0), (-1, -1), 4.5),
    ("LEFTPADDING", (0, 0), (-1, -1), 5),
    ("RIGHTPADDING", (0, 0), (-1, -1), 5),
]


def table(headings, rows, widths, text_columns=(0,), total=False, empty=""):
    """Headings on olive, text left and numbers right.

    `widths` are shares of the page. The last row is a bold total when `total`;
    `empty` is the line printed when there are no rows.
    """
    if not rows:
        rows = [[empty] + [""] * (len(headings) - 1)]
    total_row = len(rows) if total else None
    cells = [[
        text(heading, HEAD_LEFT if i in text_columns else HEAD_RIGHT) for i, heading in enumerate(headings)
    ]]
    for number, row in enumerate(rows, start=1):
        style = LABEL if number == total_row else CELL
        # Text goes in as paragraphs, so a long name wraps inside its column.
        cells.append([
            text(value, style) if i in text_columns and isinstance(value, str) else value
            for i, value in enumerate(row)
        ])
    drawn = Table(cells, colWidths=[PAGE_WIDTH * w for w in widths], repeatRows=1)
    drawn.setStyle(TableStyle([
        *CELL_STYLE,
        *(("ALIGN", (column, 0), (column, -1), "LEFT") for column in text_columns),
        *_frame(0, len(headings) - 1, len(rows)),
        *(_total_style(0, len(headings) - 1, total_row) if total else []),
    ]))
    return drawn


def pair(left, right):
    """Two label-and-number tables side by side, drawn as one table so it breaks across pages.

    Each side is (headings, rows, total): `total` is the label of the row that totals the ones above it, or None.
    """
    depth = max(len(rows) for _, rows, _ in (left, right))
    cells = [[""] * 5 for _ in range(depth + 1)]
    commands = [*CELL_STYLE]
    for column, (headings, rows, total) in ((0, left), (3, right)):
        cells[0][column] = text(headings[0], HEAD_LEFT)
        cells[0][column + 1] = text(headings[1], HEAD_RIGHT)
        commands += _frame(column, column + 1, len(rows))
        for number, (label, value) in enumerate(rows, start=1):
            is_total = label == total
            cells[number][column] = text(label, LABEL if is_total else CELL)
            cells[number][column + 1] = str(value)
            if is_total:
                commands += _total_style(column, column + 1, number)
    drawn = Table(cells, colWidths=[PAGE_WIDTH * w for w in (0.38, 0.11, 0.02, 0.38, 0.11)], repeatRows=1)
    drawn.setStyle(TableStyle(commands))
    return drawn


def _frame(first, last, rows):
    """The border and olive heading row of a table in columns `first` to `last`."""
    return [
        ("BACKGROUND", (first, 0), (last, 0), HEAD),
        ("BOX", (first, 0), (last, rows), 0.5, GRID),
        ("INNERGRID", (first, 0), (last, rows), 0.4, GRID),
        ("LINEBELOW", (first, 0), (last, 0), 0.8, HEAD_LINE),
    ]


def _total_style(first, last, row):
    return [
        ("BACKGROUND", (first, row), (last, row), HEAD),
        ("FONTNAME", (first, row), (last, row), "Times-Bold"),
        ("LINEABOVE", (first, row), (last, row), 0.8, HEAD_LINE),
    ]


def boxes(rows, widths, *commands):
    """A plain grid of paragraphs; `commands` are its own TableStyle lines."""
    drawn = Table(rows, colWidths=[PAGE_WIDTH * w for w in widths])
    drawn.setStyle(TableStyle([
        ("BOX", (0, 0), (-1, -1), 0.5, GRID),
        ("INNERGRID", (0, 0), (-1, -1), 0.4, GRID),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        *commands,
    ]))
    return drawn


def write_in(rows):
    """Labelled boxes left blank to fill in by hand: (label, lines) each."""
    return boxes(
        [[text(label, LABEL), WriteInLines(PAGE_WIDTH * 0.72 - 12, lines)] for label, lines in rows],
        (0.28, 0.72),
        ("BACKGROUND", (0, 0), (0, -1), HEAD),
        ("VALIGN", (0, 0), (0, -1), "MIDDLE"),
    )


def approval():
    """The sign-off lines: a name, signature and date for each of SIGNATORIES."""
    rows = [
        [text(step, CELL, bold=True), text(office, CELL),
         *(text(word, PLACEHOLDER) for word in ("Name", "Signature", "Date"))]
        for step, office in SIGNATORIES
    ]
    drawn = Table(rows, colWidths=[PAGE_WIDTH * w for w in (0.15, 0.4, 0.17, 0.16, 0.12)])
    drawn.setStyle(TableStyle([
        ("LINEBELOW", (1, 0), (-1, -1), 0.6, HexColor("#9A9A9A")),
        ("VALIGN", (0, 0), (-1, -1), "BOTTOM"),
        ("TOPPADDING", (0, 0), (-1, -1), 8),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]))
    return drawn


# ─── Tiles ──────────────────────────────────────────────────────────────────

TILES_ACROSS = 4
TILE_GAP = 0.02


def tiles(cards):
    """Headline figures as (value, label, colour) tiles, four to a row, each under a coloured edge."""
    rows, heights, commands = [], [], [("VALIGN", (0, 0), (-1, -1), "MIDDLE")]
    for start in range(0, len(cards), TILES_ACROSS):
        if rows:
            rows.append([""] * (2 * TILES_ACROSS - 1))
            heights.append(2.5 * mm)
        # Every second column is the gap between two tiles.
        row = [""] * (2 * TILES_ACROSS - 1)
        for i, (value, label, colour) in enumerate(cards[start:start + TILES_ACROSS]):
            at = (i * 2, len(rows))
            row[i * 2] = [text(value, TILE_NUMBER), text(label, TILE_LABEL)]
            commands += [
                ("BOX", at, at, 0.5, GRID), ("LINEABOVE", at, at, 2.5, colour),
                ("TOPPADDING", at, at, 6), ("BOTTOMPADDING", at, at, 7),
            ]
        rows.append(row)
        heights.append(None)
    tile = (1 - (TILES_ACROSS - 1) * TILE_GAP) / TILES_ACROSS
    widths = [PAGE_WIDTH * (TILE_GAP if i % 2 else tile) for i in range(2 * TILES_ACROSS - 1)]
    drawn = Table(rows, colWidths=widths, rowHeights=heights)
    drawn.setStyle(TableStyle(commands))
    return drawn


# ─── The chart ──────────────────────────────────────────────────────────────


def bar_chart(names, series):
    """Bars side by side over `names`; `series` is (name, values, colour) each, in the legend's order."""
    drawing = Drawing(PAGE_WIDTH, 62 * mm)
    drawing.add(_bars(names, series))
    drawing.add(_legend(series))
    return drawing


def _bars(names, series):
    chart = VerticalBarChart()
    chart.x, chart.y = 25, 12 * mm
    chart.width, chart.height = PAGE_WIDTH - 30, 40 * mm
    chart.data = [values for _, values, _ in series]
    for i, (_, _, colour) in enumerate(series):
        chart.bars[i].fillColor = colour
    chart.bars.strokeColor = None
    chart.barSpacing, chart.groupSpacing = 1, 6
    chart.categoryAxis.categoryNames = names
    # Many names are set at a slant, or they would run into each other.
    crowded = len(names) > 14
    chart.categoryAxis.labels.angle = 45 if crowded else 0
    chart.categoryAxis.labels.boxAnchor = "ne" if crowded else "n"
    chart.categoryAxis.labels.fontName = chart.valueAxis.labels.fontName = "Times-Roman"
    chart.categoryAxis.labels.fontSize = chart.valueAxis.labels.fontSize = 7.5
    chart.valueAxis.valueMin = 0
    chart.valueAxis.valueStep = max(1, max(chart.data[0]) // 5)
    chart.valueAxis.gridStrokeColor = HexColor("#ECECEC")
    chart.valueAxis.visibleGrid = True
    return chart


def _legend(series):
    legend = Legend()
    legend.x, legend.y = 25, 60 * mm
    legend.alignment = "right"
    legend.columnMaximum = 1
    legend.deltax = 60
    legend.fontName, legend.fontSize = "Times-Roman", 8.5
    legend.colorNamePairs = [(colour, name) for name, _, colour in series]
    return legend


# ─── Small drawings ─────────────────────────────────────────────────────────


class Pill(Flowable):
    """A word in a rounded tint; `tone` is a key of PILL_TONES."""

    def __init__(self, words, tone):
        super().__init__()
        self.words = words
        self.ink, self.fill = (HexColor(code) for code in PILL_TONES[tone])

    def wrap(self, *_):
        self.width = stringWidth(self.words, "Times-Bold", 8) + 8
        return self.width, 11.5

    def draw(self):
        self.canv.setFillColor(self.fill)
        self.canv.roundRect(0, 0, self.width, 11.5, 2, stroke=0, fill=1)
        self.canv.setFillColor(self.ink)
        self.canv.setFont("Times-Bold", 8)
        self.canv.drawString(4, 3.2, self.words)


class ProgressBar(Flowable):
    """How far a figure has come towards its target, `share` running from 0 to 1."""

    def __init__(self, share, width):
        super().__init__()
        self.share, self.width = share, width

    def wrap(self, *_):
        return self.width, 4

    def draw(self):
        self._bar(HexColor("#E4E4E4"), self.width)
        if self.share:
            self._bar(BROWN, max(3, self.width * self.share))

    def _bar(self, colour, width):
        self.canv.setFillColor(colour)
        self.canv.roundRect(0, 0.5, width, 3, 1.5, stroke=0, fill=1)


class LetterheadRule(Flowable):
    """The letterhead's band, lime fading into KSG Brown."""

    STEPS = 90

    def wrap(self, *_):
        return PAGE_WIDTH, 4

    def draw(self):
        step = PAGE_WIDTH / self.STEPS
        for i in range(self.STEPS):
            self.canv.setFillColor(linearlyInterpolatedColor(LIME, BROWN, 0, self.STEPS - 1, i))
            self.canv.rect(PAGE_WIDTH * i / self.STEPS, 0, step + 0.5, 4, stroke=0, fill=1)


class WriteInLines(Flowable):
    """Ruled lines to write on by hand."""

    def __init__(self, width, lines):
        super().__init__()
        self.width, self.lines = width, lines

    def wrap(self, *_):
        return self.width, self.lines * 7 * mm

    def draw(self):
        self.canv.setStrokeColor(HexColor("#C9C9C9"))
        self.canv.setLineWidth(0.4)
        for i in range(self.lines):
            y = i * 7 * mm + 1
            self.canv.line(0, y, self.width, y)


# ─── The page ───────────────────────────────────────────────────────────────


def letterhead(title, subtitle, as_at):
    """The top of the first page: who the report is from, its title and its date."""
    return [
        _organisation(), space(2.5), LetterheadRule(), space(6),
        text(title, TITLE), space(1.5), text(subtitle, SUBTITLE), text(as_at, AS_AT),
    ]


def _organisation():
    """The school's name, beside its logo when the file is there."""
    words = [text(fmt.ORGANISATION, LETTERHEAD), text(fmt.UNIT, UNIT)]
    if LOGO.exists():
        logo = Image(str(LOGO), width=24 * mm, height=17 * mm, kind="proportional")
        top = Table([[logo, words]], colWidths=[28 * mm, PAGE_WIDTH - 28 * mm])
    else:
        top = Table([[words]], colWidths=[PAGE_WIDTH])
    top.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("LEFTPADDING", (0, 0), (-1, -1), 0)]))
    return top


class NumberedCanvas(Canvas):
    """Holds each page back until the last, so the footer can say "of N"."""

    def __init__(self, *args, footer, **kwargs):
        super().__init__(*args, **kwargs)
        self._footer = footer
        self._pages = []

    def showPage(self):
        self._pages.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        for page in self._pages:
            self.__dict__.update(page)
            self._draw_footer(len(self._pages))
            super().showPage()
        super().save()

    def _draw_footer(self, pages):
        self.setFont("Times-Roman", 7.5)
        self.setFillColor(MUTED)
        self.drawString(MARGIN, 11 * mm, "Kenya School of Government, Maintenance Section")
        self.drawCentredString(A4[0] * 0.56, 11 * mm, self._footer)
        self.drawRightString(A4[0] - MARGIN, 11 * mm, f"Page {self._pageNumber} of {pages}")


def write_document(buffer, content, *, title, subject, footer):
    """Lay `content` out on A4 pages, each with its footer, into `buffer`."""
    document = SimpleDocTemplate(
        # The frame pads 6pt inside each margin; taking it off puts the content on the margin.
        buffer, pagesize=A4, leftMargin=MARGIN - 6, rightMargin=MARGIN - 6,
        topMargin=16 * mm, bottomMargin=20 * mm, title=title, author="Resolver", subject=subject,
    )
    document.build(content, canvasmaker=partial(NumberedCanvas, footer=footer))
