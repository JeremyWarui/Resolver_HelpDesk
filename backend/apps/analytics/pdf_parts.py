"""The pieces a PDF report is built from: text styles, tables, tiles, the letterhead and the page footer."""

from functools import partial
from pathlib import Path
from xml.sax.saxutils import escape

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

BROWN, LIME, BAND, HEAD, INK, MUTED = (
    HexColor(f"#{code}")
    for code in (fmt.KSG_BROWN, fmt.KSG_LIME, fmt.KSG_BAND, fmt.KSG_HEAD, fmt.INK, fmt.MUTED)
)
GRID = HexColor("#D4D4D4")
WHITE = HexColor("#FFFFFF")
RED = HexColor("#A8281E")
SOUND = HexColor("#C5CC98")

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


def _style(name, size=10, leading=13, font="Helvetica", **options):
    return ParagraphStyle(name, fontName=font, fontSize=size, leading=leading, **{"textColor": INK, **options})


def style(name, size, leading, bold=False, colour=INK):
    """A paragraph style of a page's own."""
    return _style(name, size, leading, "Helvetica-Bold" if bold else "Helvetica", textColor=colour)


BODY = _style("body", alignment=TA_JUSTIFY)
SUBHEADING = _style("subheading", 11, 14, "Helvetica-Bold")
HEADLINE = _style("headline", 11.5, 15, "Helvetica-Bold")
NOTE = _style("note", 8.3, 10.5, "Helvetica-Oblique", textColor=MUTED)
CELL = _style("cell", 9.3, 11.3)
LABEL = _style("label", 9, 11, "Helvetica-Bold")
HEAD_LEFT = _style("head-left", 9.3, 11, "Helvetica-Bold")
HEAD_RIGHT = _style("head-right", 9.3, 11, "Helvetica-Bold", alignment=TA_RIGHT)
SECTION = _style("section", 11.5, 14, "Helvetica-Bold")
LETTERHEAD = _style("letterhead", 15, 18, "Helvetica-Bold")
UNIT = _style("unit", 10.5, textColor=MUTED)
TITLE = _style("title", 15, 19, "Helvetica-Bold", alignment=TA_CENTER)
SUBTITLE = _style("subtitle", 10.5, 14, "Helvetica-Oblique", alignment=TA_CENTER)
AS_AT = _style("as-at", 8.5, 11, "Helvetica-Oblique", alignment=TA_CENTER, textColor=MUTED)
BOX_LABEL = _style("box-label", 7.3, 9, textColor=MUTED)
BOX_VALUE = _style("box-value", 10.5, 13, "Helvetica-Bold")
BOX_NOTE = _style("box-note", 8, 10, "Helvetica-Oblique", textColor=MUTED)
PLACEHOLDER = _style("placeholder", 9.3, 11.3, textColor=MUTED)


def text(words, style=BODY, *, bold=False, colour=None, after=""):
    """A paragraph of plain words: a "<" or "&" in them prints as typed. `after` follows them, small."""
    markup = escape(str(words))
    if bold:
        markup = f"<b>{markup}</b>"
    if colour:
        markup = f"<font color='{colour}'>{markup}</font>"
    if after:
        markup += f"<font size='9.5'>{escape(after)}</font>"
    return Paragraph(markup, style)


def headline(words):
    """The one sentence a page is read for."""
    return text(words, HEADLINE)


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
    ("FONTNAME", (0, 0), (-1, -1), "Helvetica"),
    ("FONTSIZE", (0, 0), (-1, -1), 9.3),
    ("TEXTCOLOR", (0, 0), (-1, -1), INK),
    ("ALIGN", (0, 0), (-1, -1), "RIGHT"),
    ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ("TOPPADDING", (0, 0), (-1, -1), 2.5),
    ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ("LEFTPADDING", (0, 0), (-1, -1), 5),
    ("RIGHTPADDING", (0, 0), (-1, -1), 5),
]


def table(headings, rows, widths, text_columns=(0,), empty=""):
    """Headings on olive, text left and numbers right.

    `widths` are shares of the page. `empty` is the line printed when there are no rows.
    """
    if not rows:
        rows = [[empty] + [""] * (len(headings) - 1)]
    cells = [[
        text(heading, HEAD_LEFT if i in text_columns else HEAD_RIGHT) for i, heading in enumerate(headings)
    ]]
    for row in rows:
        # Text goes in as paragraphs, so a long name wraps inside its column.
        cells.append([
            text(value, LABEL if i == 0 else CELL) if i in text_columns and isinstance(value, str) else value
            for i, value in enumerate(row)
        ])
    drawn = Table(cells, colWidths=[PAGE_WIDTH * w for w in widths], repeatRows=1)
    drawn.setStyle(TableStyle([
        *CELL_STYLE,
        *(("ALIGN", (column, 0), (column, -1), "LEFT") for column in text_columns),
        ("BACKGROUND", (0, 0), (-1, 0), HEAD),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, GRID),
    ]))
    return drawn


def columns(cells, fills=()):
    """Lists of flowables side by side in equal columns, each on its colour of `fills` when given."""
    drawn = Table([cells], colWidths=[PAGE_WIDTH / len(cells)] * len(cells))
    drawn.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 9 if fills else 0),
        ("TOPPADDING", (0, 0), (-1, -1), 5 if fills else 0),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7 if fills else 0),
        *(("BACKGROUND", (i, 0), (i, 0), fill) for i, fill in enumerate(fills)),
    ]))
    return drawn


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


# ─── Small drawings ─────────────────────────────────────────────────────────


class Pill(Flowable):
    """A word in a rounded tint; `tone` is a key of PILL_TONES."""

    def __init__(self, words, tone):
        super().__init__()
        self.words = words
        self.ink, self.fill = (HexColor(code) for code in PILL_TONES[tone])

    def wrap(self, *_):
        self.width = stringWidth(self.words, "Helvetica-Bold", 8) + 8
        return self.width, 11.5

    def draw(self):
        self.canv.setFillColor(self.fill)
        self.canv.roundRect(0, 0, self.width, 11.5, 2, stroke=0, fill=1)
        self.canv.setFillColor(self.ink)
        self.canv.setFont("Helvetica-Bold", 8)
        self.canv.drawString(4, 3.2, self.words)


class Dots(Flowable):
    """A square for each facility: `sound` pale ones, then `marked` red ones."""

    def __init__(self, sound, marked, width, height):
        super().__init__()
        self.sound, self.count, self.width, self.height = sound, sound + marked, width, height
        # The largest square, up to 14 points with its gap, that fits them all.
        self.step = 14
        while self.count > (width // self.step) * (height // self.step) and self.step > 2:
            self.step -= 0.5

    def wrap(self, *_):
        return self.width, self.height

    def draw(self):
        across = int(self.width // self.step)
        for i in range(self.count):
            self.canv.setFillColor(SOUND if i < self.sound else RED)
            row, column = divmod(i, across)
            self.canv.rect(column * self.step, self.height - (row + 1) * self.step + 2,
                           self.step - 2, self.step - 2, stroke=0, fill=1)


class Bars(Flowable):
    """Bars across, a (label, share from 0 to 1, words) each; `goal` draws a red line at that share."""

    def __init__(self, bars, width, height, goal=None):
        super().__init__()
        self.bars, self.width, self.goal = bars, width, goal
        # Rows close up when there are many.
        self.step = min(13.2, height / max(1, len(bars)))
        self.height = max(height, self.step * len(bars))

    def wrap(self, *_):
        return self.width, self.height

    def draw(self):
        size = min(8, self.step - 1)
        left = max((stringWidth(label, "Helvetica", size) for label, _, _ in self.bars), default=0) + 6
        right = max((stringWidth(words, "Helvetica", size) for _, _, words in self.bars), default=0) + 6
        room, thick = self.width - left - right, self.step * 0.68
        for i, (label, share, words) in enumerate(self.bars):
            base = self.height - (i + 1) * self.step + (self.step - thick) / 2
            self._rect(HexColor("#EEEEEE"), left, base, room, thick)
            if share:
                self._rect(BROWN, left, base, room * share, thick)
            if self.goal:
                self._rect(RED, left + room * self.goal, base - 1, 1.4, thick + 2)
            self.canv.setFillColor(INK)
            self.canv.setFont("Helvetica", size)
            self.canv.drawString(0, base + 1.5, label)
            self.canv.drawString(left + room + 6, base + 1.5, words)

    def _rect(self, colour, x, y, width, height):
        self.canv.setFillColor(colour)
        self.canv.rect(x, y, width, height, stroke=0, fill=1)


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


def rule():
    """A lime line across the page."""
    drawn = Table([[""]], colWidths=[PAGE_WIDTH], rowHeights=[3])
    drawn.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), LIME)]))
    return drawn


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
        self.setFont("Helvetica", 7.5)
        self.setFillColor(MUTED)
        self.drawString(MARGIN, 11 * mm, "Kenya School of Government, Maintenance Section")
        self.drawCentredString(A4[0] * 0.56, 11 * mm, self._footer)
        self.drawRightString(A4[0] - MARGIN, 11 * mm, f"Page {self._pageNumber} of {pages}")


def write_document(buffer, content, *, title, subject, footer):
    """Lay `content` out on A4 pages, each with its footer, into `buffer`."""
    document = SimpleDocTemplate(
        # The frame pads 6pt inside each margin; taking it off puts the content on the margin.
        buffer, pagesize=A4, leftMargin=MARGIN - 6, rightMargin=MARGIN - 6,
        topMargin=14 * mm, bottomMargin=17 * mm, title=title, author="Resolver", subject=subject,
    )
    document.build(content, canvasmaker=partial(NumberedCanvas, footer=footer))
