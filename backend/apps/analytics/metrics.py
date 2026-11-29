"""
Every number this system reports, computed once.

Four functions, and they all take the same two arguments: a Ticket queryset
that is already scoped to the caller, and the window being reported on. What
varies is the shape that comes back — one dict of figures, rows by dimension,
rows by time bucket. `bottlenecks` is the exception: what is on hold is a
snapshot of now, so it takes no window.

The window is on `created_at`, so a figure means "of the tickets raised in this
period". Two are deliberately not windowed, because the words do not mean a
period: `open_backlog` and `overdue` describe right now, and the ticket raised
before the window opened is the worst one to leave out of them. `bottlenecks`
is the same, for the same reason. That does mean
a figure like `resolution_seconds_avg` only sees the tickets raised in the
period that are already finished, so a short window flatters a slow team; widen
the window rather than reading it as the whole truth.

Durations are reported in seconds. A `timedelta` is not JSON, and a client that
divides for itself is a client that eventually divides differently.
"""

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from django.db.models import (
    Avg,
    Count,
    DurationField,
    ExpressionWrapper,
    F,
    Min,
    OuterRef,
    Q,
    Subquery,
    Value,
)
from django.db.models.functions import (
    Coalesce,
    Concat,
    NullIf,
    Trim,
    TruncDay,
    TruncMonth,
    TruncWeek,
)
from django.utils import timezone

from apps.tickets.constants import (
    ACTIVE_STATUSES,
    ESCALATED_LEVELS,
    PENDING_REASON_LABELS,
    TERMINAL_STATUSES,
)
from apps.tickets.models import TicketLog
from apps.tickets.sla import q_met, q_overdue, q_settled_with_due

BUCKETS = {"day": TruncDay, "week": TruncWeek, "month": TruncMonth}

# The campuses are in Kenya, so a day in a trend runs midnight to midnight here,
# not in UTC; the exports print times in it too.
REPORT_TZ = ZoneInfo("Africa/Nairobi")

# Kenya's financial year runs 1 July to 30 June, in four quarters from July.
FY_START_MONTH = 7
# The earliest financial year a report may ask for.
FIRST_FY = 2000

DEFAULT_DAYS = 30
MAX_DAYS = 3650

# The share of settled work that should finish on time.
SLA_TARGET_PCT = 75

# The name as `accounts.identity.display_name_parts` builds it, so one person is
# not called two things. Trim collapses blanks to "", NullIf falls back to username.
_TECHNICIAN_NAME = Coalesce(
    NullIf(
        Trim(
            Concat(
                "assigned_to__first_name",
                Value(" "),
                "assigned_to__last_name",
            )
        ),
        Value(""),
    ),
    F("assigned_to__username"),
)

# Each dimension is the value to group on, the name to show, and the relation a
# row must have to be counted at all.
DIMENSIONS = {
    "trade": (F("trade__id"), F("trade__name"), None),
    "facility": (F("facility__id"), F("facility__name"), None),
    "campus": (F("requester_campus__id"), F("requester_campus__name"), None),
    "service_item": (F("service_item__id"), F("service_item__name"), None),
    "technician": (F("assigned_to__id"), _TECHNICIAN_NAME, "assigned_to"),
    "status": (F("status"), F("status"), None),
    "priority": (F("priority__rank"), F("priority__name"), None),
}


# ─── The window ─────────────────────────────────────────────────────────────


def _aware(value):
    """A datetime from whatever the caller sent, or None if it was not one."""
    try:
        dt = value if isinstance(value, datetime) else datetime.fromisoformat(str(value))
    except (TypeError, ValueError):
        return None
    return dt if timezone.is_aware(dt) else timezone.make_aware(dt)


def _days(value) -> int:
    try:
        return min(max(int(value), 1), MAX_DAYS)
    except (TypeError, ValueError):
        return DEFAULT_DAYS


def fy_of(moment) -> int:
    """The financial year a moment falls in, named by the year it starts: 2026 for 2026/27."""
    local = timezone.localtime(moment, REPORT_TZ)
    return local.year if local.month >= FY_START_MONTH else local.year - 1


def fy_bounds(fy: int, quarter=None):
    """The first and last instant of a financial year, or of one of its quarters, in Kenyan time."""
    first, months = (0, 12) if quarter is None else ((quarter - 1) * 3, 3)
    start_month = FY_START_MONTH - 1 + first
    end_month = start_month + months
    start = datetime(fy + start_month // 12, start_month % 12 + 1, 1, tzinfo=REPORT_TZ)
    end = datetime(fy + end_month // 12, end_month % 12 + 1, 1, tzinfo=REPORT_TZ)
    return start, end - timedelta(microseconds=1)


def _fiscal_period(params, now):
    """The `?fy=` year, and `?quarter=` within it, as a period; None unless both are good.

    A period that has not started yet is not one.
    """
    fy, quarter = params.get("fy"), params.get("quarter")
    if not (isinstance(fy, str | int) and str(fy).isdigit()):
        return None
    fy = int(fy)
    if quarter in (None, ""):
        quarter = None
    elif str(quarter) in ("1", "2", "3", "4"):
        quarter = int(quarter)
    else:
        return None
    if not FIRST_FY <= fy <= fy_of(now):
        return None
    start, end = fy_bounds(fy, quarter)
    if start > now:
        return None
    return {"fy": fy, "quarter": quarter, "from": start, "to": end}


def resolve_window(params) -> dict:
    """The period being reported on, and how finely a trend over it is cut.

    `?fy=` (with `?quarter=` 1 to 4) wins, then `date_from` with `date_to`, then
    `days`. A financial period still running is counted up to now; the full
    period stays under `window["period"]` for the report's title.

    Every bad value falls back to the default window rather than raising. These
    arrive straight off the query string, and a client should not be able to
    500 the page by typing a date wrong.
    """
    now = timezone.now()
    period = _fiscal_period(params, now)
    date_from = _aware(params.get("date_from"))
    date_to = _aware(params.get("date_to"))
    if period:
        window = {"from": period["from"], "to": min(period["to"], now), "period": period}
    elif date_from and date_to and date_from <= date_to:
        window = {"from": date_from, "to": date_to}
    else:
        window = {"from": now - timedelta(days=_days(params.get("days"))), "to": now}

    bucket = params.get("bucket")
    window["bucket"] = bucket if bucket in BUCKETS else "day"
    return window


def previous_window(window: dict) -> dict:
    """The window of the same length that ends just before this one starts.

    A microsecond short, because both ends of a window are inclusive: a ticket
    raised on the seam belongs to this window, not to both.
    """
    span = window["to"] - window["from"]
    return {
        "from": window["from"] - span,
        "to": window["from"] - timedelta(microseconds=1),
        "bucket": window["bucket"],
    }


def fy_to_date(window: dict) -> dict:
    """From the start of the window's financial year to the end of the window."""
    fy = window["period"]["fy"] if "period" in window else fy_of(window["to"])
    return {"from": fy_bounds(fy)[0], "to": window["to"], "bucket": window["bucket"]}


def before(qs, window) -> dict:
    """The figures a report sets beside the period before: raised, resolved, on time and time to resolve."""
    figures = totals(qs, previous_window(window))
    return {key: figures[key] for key in ("total", "settled", "resolution_sla_pct", "resolution_seconds_avg")}


def raised_in(qs, window):
    """Narrow to the tickets raised inside the window."""
    return qs.filter(created_at__gte=window["from"], created_at__lte=window["to"])


def rated_in(qs, window):
    """Narrow to the tickets rated inside the window."""
    return qs.filter(rated_at__gte=window["from"], rated_at__lte=window["to"])


STARS = (5, 4, 3, 2, 1)


def ratings(qs) -> dict:
    """How a set of tickets was rated: how many, the average, how many with a
    comment, and how many at each star from five down."""
    rated = qs.filter(rating__isnull=False).order_by()
    figures = rated.aggregate(
        count=Count("id"),
        average=Avg("rating"),
        commented=Count("id", filter=~Q(rating_comment="")),
    )
    by_star = dict(rated.values_list("rating").annotate(n=Count("id")).order_by())
    return {
        "count": figures["count"],
        "average": round(figures["average"], 2) if figures["average"] is not None else None,
        "commented": figures["commented"],
        "stars": [{"stars": s, "count": by_star.get(s, 0)} for s in STARS],
    }


def trade_averages(qs) -> list:
    """The average rating in each trade over a set of rated tickets, by trade name."""
    rows = (
        qs.filter(rating__isnull=False)
        .order_by()
        .values("trade__name")
        .annotate(average=Avg("rating"), count=Count("id"))
        .order_by("trade__name")
    )
    return [{"trade": r["trade__name"], "average": round(r["average"], 2), "count": r["count"]} for r in rows]


# One or two stars is a low rating.
LOW_STARS = 2


def technician_ratings(qs) -> list:
    """A row per technician over rated tickets: how many, the average, the count at
    each star from one to five, and how many were low. Sorted by name."""
    rows = (
        qs.filter(rating__isnull=False, assigned_to__isnull=False)
        .order_by()
        .values("assigned_to_id")
        .annotate(
            name=_TECHNICIAN_NAME,
            count=Count("id"),
            average=Avg("rating"),
            **{f"s{s}": Count("id", filter=Q(rating=s)) for s in sorted(STARS)},
        )
    )
    return sorted(
        (
            {
                "id": r["assigned_to_id"],
                "full_name": r["name"],
                "count": r["count"],
                "average": round(r["average"], 2),
                "stars": [r[f"s{s}"] for s in sorted(STARS)],
                "low": sum(r[f"s{s}"] for s in sorted(STARS) if s <= LOW_STARS),
            }
            for r in rows
        ),
        key=lambda row: row["full_name"].lower(),
    )


def cell_ratings(qs) -> dict:
    """The average and count of the ratings on rated tickets, per (trade id, campus id)."""
    rows = (
        qs.filter(rating__isnull=False)
        .order_by()
        .values("trade_id", "requester_campus_id")
        .annotate(average=Avg("rating"), count=Count("id"))
    )
    return {(r["trade_id"], r["requester_campus_id"]): (r["average"], r["count"]) for r in rows}


def waiting_for_rating(qs, now=None) -> dict:
    """Resolved tickets nobody has rated yet, as of now: how many, at how many
    campuses, and how many whole days the oldest has waited since it was resolved."""
    waiting = qs.filter(status="resolved", rated_at__isnull=True).order_by()
    figures = waiting.aggregate(
        count=Count("id"), campuses=Count("requester_campus", distinct=True), oldest=Min("resolved_at")
    )
    oldest = figures["oldest"]
    return {
        "count": figures["count"],
        "campuses": figures["campuses"],
        "oldest_days": ((now or timezone.now()) - oldest).days if oldest else None,
    }


def rated_share(qs, window) -> float | None:
    """Of the tickets resolved in the window, the percentage rated since."""
    resolved = qs.filter(resolved_at__gte=window["from"], resolved_at__lte=window["to"]).order_by()
    figures = resolved.aggregate(total=Count("id"), rated=Count("id", filter=Q(rated_at__isnull=False)))
    return _pct(figures["rated"], figures["total"])


# ─── The figures ────────────────────────────────────────────────────────────


def _duration(expression):
    return ExpressionWrapper(expression, output_field=DurationField())


def measured(qs):
    """Attach the first-assignment timestamp, which response time is measured to.

    A subquery, not a join: a ticket with twelve log rows must still count once.
    `assigned` is written by both the claim and the first hand-over; a later
    reassignment writes `reassigned`, so this is the moment the ticket first
    reached somebody.
    """
    first_assigned = (
        TicketLog.objects.filter(ticket=OuterRef("pk"), event_type="assigned")
        .order_by("created_at")
        .values("created_at")[:1]
    )
    return qs.annotate(first_assigned_at=Subquery(first_assigned))


def _figure_set() -> dict:
    """The figures every total and every breakdown row carries.

    One definition, so a facility's resolution time and the campus total above
    it can never be computed two different ways. Only valid over a queryset that
    has been through `measured()`: two of these read `first_assigned_at`.
    """
    settled = Q(status__in=TERMINAL_STATUSES)
    responded = Q(first_assigned_at__isnull=False)
    return {
        "total": Count("id"),
        "open": Count("id", filter=Q(status__in=ACTIVE_STATUSES)),
        "settled": Count("id", filter=settled),
        "escalated": Count("id", filter=Q(current_level__in=ESCALATED_LEVELS)),
        "escalated_hos": Count("id", filter=Q(current_level="hos")),
        "escalated_hod": Count("id", filter=Q(current_level="hod")),
        "closed": Count("id", filter=Q(status="closed")),
        "closed_rated": Count("id", filter=Q(status="closed", rated_at__isnull=False)),
        # Holds come out: a job that waited three days on a part nobody could
        # supply did not take three days of anybody's work. Measured from the
        # clock's start, so a reopened ticket is timed on its latest attempt,
        # the same attempt its SLA outcome judges.
        "resolution_seconds_avg": Avg(
            _duration(F("resolved_at") - F("clock_started_at") - F("accumulated_pause")),
            filter=settled & Q(resolved_at__isnull=False),
        ),
        "resolution_sla_measurable": Count("id", filter=q_settled_with_due()),
        "resolution_sla_met": Count("id", filter=q_met()),
        "response_seconds_avg": Avg(
            _duration(F("first_assigned_at") - F("created_at")), filter=responded
        ),
        "response_sla_measurable": Count(
            "id", filter=responded & Q(response_due_at__isnull=False)
        ),
        "response_sla_met": Count(
            "id",
            filter=responded
            & Q(
                response_due_at__isnull=False,
                first_assigned_at__lte=F("response_due_at"),
            ),
        ),
        "rating_avg": Avg("rating"),
        "rating_count": Count("rating"),
    }


def _seconds(value):
    return round(value.total_seconds(), 1) if value is not None else None


def _pct(met, measurable):
    return round(met / measurable * 100, 1) if measurable else None


def _report(row: dict) -> dict:
    """Turn one row of raw aggregates into the shape that is reported.

    Durations become seconds, met-of-measurable pairs become percentages, and
    `missed` is named: a settled ticket that finished after its target. Overdue
    is a different word for a different thing and is not computed here.
    """
    met = row.pop("resolution_sla_met")
    measurable = row.pop("resolution_sla_measurable")
    row["missed"] = measurable - met
    row["resolution_sla_pct"] = _pct(met, measurable)
    # Completion is how much of the period's work is finished; the SLA
    # percentage is how much of the finished work was on time.
    row["completion_pct"] = _pct(row["settled"], row["total"])
    row["rated_pct"] = _pct(row.pop("closed_rated"), row["closed"])
    row["response_sla_pct"] = _pct(
        row.pop("response_sla_met"), row.pop("response_sla_measurable")
    )
    row["resolution_seconds_avg"] = _seconds(row["resolution_seconds_avg"])
    row["response_seconds_avg"] = _seconds(row["response_seconds_avg"])
    row["rating_avg"] = round(row["rating_avg"], 2) if row["rating_avg"] else None
    return row


def totals(qs, window: dict) -> dict:
    """The figures for the whole of the caller's scope over the window."""
    figures = _report(measured(raised_in(qs, window)).aggregate(**_figure_set()))

    # Not windowed. "Backlog" and "overdue" describe the section now, and the
    # ticket raised before the window opened is the worst one to drop.
    figures.update(
        qs.aggregate(
            open_backlog=Count("id", filter=Q(status__in=ACTIVE_STATUSES)),
            overdue=Count("id", filter=q_overdue()),
        )
    )
    return figures


def group(qs, window: dict, dimensions) -> list:
    """The same figures, cut by one or two dimensions.

    Two dimensions is what facility health is: tickets by facility *and* trade,
    so a row says which building keeps breaking and which craft it breaks for.
    An unknown dimension comes back empty rather than raising, so a stale client
    cannot 500 the page.
    """
    specs = [DIMENSIONS[d] for d in dimensions if d in DIMENSIONS]
    if not specs or len(specs) != len(dimensions):
        return []

    rows = raised_in(qs, window)
    for _, _, required in specs:
        if required:
            # A row missing the relation is a gap in the data, not a bucket
            # named "None": an unassigned ticket is not a technician's workload.
            rows = rows.filter(**{f"{required}__isnull": False})

    keys = {}
    for index, (key_expr, label_expr, _) in enumerate(specs):
        suffix = "" if index == 0 else f"_{index + 1}"
        keys[f"key{suffix}"] = key_expr
        keys[f"label{suffix}"] = label_expr

    return [
        _report(row)
        for row in measured(rows)
        .values(**keys)
        .annotate(**_figure_set())
        # Load-bearing, not cosmetic. `scoped_ticket_qs` orders by `-updated_at`,
        # and an explicit ordering field joins the GROUP BY, splitting every
        # bucket into one row per ticket. Ordering here replaces it. Biggest
        # bucket first is what a chart and a table both want anyway.
        .order_by("-total")
    ]


# The trail events `movement` counts, in the order a report lists them.
MOVEMENT_EVENTS = ("assigned", "reassigned", "resolved", "reopened", "closed", "escalated_hos", "escalated_hod")


def movement(qs, window: dict) -> dict:
    """How often each thing happened to the work in the window, from the trail.

    By when it happened, whenever the ticket was raised, so a job raised last
    quarter and resolved in this one counts here. An escalation counts under
    the level it reached.
    """
    rows = (
        TicketLog.objects.filter(
            ticket__in=qs.order_by().values("pk"),
            created_at__gte=window["from"],
            created_at__lte=window["to"],
        )
        .values("event_type", "to_value")
        .annotate(n=Count("id"))
        .order_by()
    )
    counts = dict.fromkeys(MOVEMENT_EVENTS, 0)
    for row in rows:
        key = f"escalated_{row['to_value']}" if row["event_type"] == "escalated" else row["event_type"]
        if key in counts:
            counts[key] += row["n"]
    return counts


def bottlenecks(qs) -> list:
    """What is on hold right now, by reason, with the oldest hold in each and the
    trades the held tickets are in, most first.

    A snapshot, never windowed: `pending_reason` clears when work resumes, so
    no hold history is kept. Do not add a history column without deciding that.
    """
    held = qs.filter(status="pending").exclude(pending_reason="")
    rows = (
        held.values(key=F("pending_reason"))
        .annotate(total=Count("id"), since=Min("paused_at"))
        # Clears the scope queryset's `-updated_at`; see `group`.
        .order_by("-total")
    )
    trades = {}
    for row in (
        held.values("pending_reason", label=F("trade__name"), code=F("trade__code"))
        .annotate(total=Count("id"))
        .order_by("-total", "label")
    ):
        trades.setdefault(row["pending_reason"], []).append(
            {"label": row["label"], "code": row["code"], "total": row["total"]}
        )
    return [
        {
            "key": row["key"],
            # Fall back to the code: a reason retired from the list still has
            # tickets behind it, and a report must not 500 over one.
            "label": PENDING_REASON_LABELS.get(row["key"], row["key"]),
            "total": row["total"],
            "since": row["since"],
            "trades": trades.get(row["key"], []),
        }
        for row in rows
    ]


def snapshot(qs, dimensions) -> list:
    """Live work right now, cut by one or two dimensions, keyed like `group`.

    Never windowed, like `open_backlog`: what is open, overdue, with the HOD or
    still unassigned describes now. `live_assigned` is what technicians hold.
    """
    keys = {}
    for index, name in enumerate(dimensions):
        key_expr, label_expr, _ = DIMENSIONS[name]
        suffix = "" if index == 0 else f"_{index + 1}"
        keys[f"key{suffix}"] = key_expr
        keys[f"label{suffix}"] = label_expr
    return list(
        qs.filter(status__in=ACTIVE_STATUSES)
        .values(**keys)
        .annotate(
            open_now=Count("id"),
            waiting=Count("id", filter=Q(status="open")),
            with_technician=Count("id", filter=Q(status__in=("assigned", "in_progress"))),
            on_hold=Count("id", filter=Q(status="pending")),
            overdue=Count("id", filter=q_overdue()),
            at_hod=Count("id", filter=Q(current_level="hod")),
            live_assigned=Count("id", filter=Q(assigned_to__isnull=False)),
        )
        # Clears the scope queryset's ordering; see `group`.
        .order_by()
    )


def working_links(campus_ids):
    """Every (campus, trade) link held by a technician who can still sign in."""
    from apps.accounts.models import TechnicianTrade

    return TechnicianTrade.objects.filter(campus_id__in=campus_ids, user__is_active=True)


def technicians_by(campus_ids, field) -> dict:
    """How many working technicians each campus or trade has at `campus_ids`, each
    counted once: {id: count}. `field` is "campus_id" or "trade_id"."""
    rows = (
        working_links(campus_ids)
        .values(field)
        .annotate(n=Count("user_id", distinct=True))
        .order_by()
    )
    return {row[field]: row["n"] for row in rows}


def technicians_by_pair(campus_ids) -> dict:
    """How many working technicians cover each (campus_id, trade_id) pair."""
    rows = (
        working_links(campus_ids)
        .values("campus_id", "trade_id")
        .annotate(n=Count("user_id", distinct=True))
        .order_by()
    )
    return {(row["campus_id"], row["trade_id"]): row["n"] for row in rows}


def staffed_pairs(campus_ids) -> set:
    """Every (campus_id, trade_id) pair at least one working technician covers."""
    return set(technicians_by_pair(campus_ids))


def resolved_by_day(qs, window: dict) -> list:
    """How many tickets were resolved on each Kenyan day of the window.

    By when the work was resolved, whenever it was raised: `trend` counts what
    was raised in a day; this counts what was finished in it.
    """
    return list(
        qs.filter(resolved_at__gte=window["from"], resolved_at__lte=window["to"])
        .annotate(day=TruncDay("resolved_at", tzinfo=REPORT_TZ))
        .values("day")
        .annotate(total=Count("id"))
        # Clears the scope queryset's ordering; see `group`.
        .order_by("day")
    )


def trend(qs, window: dict, bucket: str) -> list:
    """Volume over time, one row per bucket. Empty buckets are absent, not zero."""
    truncate = BUCKETS.get(bucket, TruncDay)
    return list(
        raised_in(qs, window)
        .annotate(bucket=truncate("created_at", tzinfo=REPORT_TZ))
        .values("bucket")
        .annotate(
            total=Count("id"),
            settled=Count("id", filter=Q(status__in=TERMINAL_STATUSES)),
        )
        # Also clears the scope queryset's `-updated_at`; see `group`.
        .order_by("bucket")
    )
