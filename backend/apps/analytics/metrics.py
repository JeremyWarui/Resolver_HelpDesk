"""
Every figure the reports show, computed once over a scoped Ticket queryset. A
window filters on `created_at`; `open_backlog`, `overdue`, `snapshot` and
`bottlenecks` describe now and take none. Durations are seconds.
"""

import statistics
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
    Sum,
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

from apps.org.models import problem_label
from apps.tickets.models import (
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
    "facility_type": (F("facility__facility_type__id"), F("facility__facility_type__name"), None),
    "campus": (F("requester_campus__id"), F("requester_campus__name"), None),
    "service_item": (F("service_item__id"), problem_label(), None),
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
    elif date_from and date_to and date_from <= date_to and date_from.year >= FIRST_FY and (date_to - date_from).days <= MAX_DAYS:
        window = {"from": date_from, "to": date_to}
    else:
        window = {"from": now - timedelta(days=_days(params.get("days"))), "to": now}

    bucket = params.get("bucket")
    window["bucket"] = bucket if bucket in BUCKETS else "day"
    return window


def previous_window(window: dict) -> dict:
    """The window a report sets beside this one.

    A financial quarter or year is set beside the whole one before it, or, while
    this one is still running, as much of it as this one has run. Any other window
    is set beside the one of the same length ending a microsecond before it starts,
    as both ends are inclusive.
    """
    span = window["to"] - window["from"]
    period = window.get("period")
    if period:
        fy, quarter = period["fy"], period["quarter"]
        if quarter is None:
            fy -= 1
        elif quarter == 1:
            fy, quarter = fy - 1, 4
        else:
            quarter -= 1
        start, end = fy_bounds(fy, quarter)
        if window["to"] < period["to"]:
            return {"from": start, "to": min(start + span, end), "bucket": window["bucket"]}
        return {"from": start, "to": end, "bucket": window["bucket"], "whole_months": True}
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


def cell_rating_sums(qs) -> dict:
    """The sum and count of the stars on rated tickets, per (trade id, campus id): exact, for `tenths`."""
    rows = (
        qs.filter(rating__isnull=False)
        .order_by()
        .values("trade_id", "requester_campus_id")
        .annotate(total=Sum("rating"), count=Count("id"))
    )
    return {(r["trade_id"], r["requester_campus_id"]): (r["total"], r["count"]) for r in rows}


def waiting_for_rating(qs) -> dict:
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
        "oldest_days": (timezone.now() - oldest).days if oldest else None,
    }


def rated_share(qs, window) -> float | None:
    """Of the tickets resolved in the window, the percentage rated since."""
    resolved = qs.filter(resolved_at__gte=window["from"], resolved_at__lte=window["to"]).order_by()
    figures = resolved.aggregate(total=Count("id"), rated=Count("id", filter=Q(rated_at__isnull=False)))
    return _pct(figures["rated"], figures["total"])


def whole_share(part: int, whole: int) -> int | None:
    """`part` as a whole percentage of `whole`, halves up, in whole numbers so no float tips a half; None of nothing."""
    return (200 * part + whole) // (2 * whole) if whole else None


def tenths(total: int, count: int) -> float | None:
    """An average of whole stars to one place, halves up, from their exact sum; None with no ratings."""
    return (20 * total + count) // (2 * count) / 10 if count else None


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
        "settled_rated": Count("id", filter=settled & Q(rating__isnull=False)),
        # Raised in the window, open past target now: late, with no outcome yet.
        "overdue_raised": Count("id", filter=q_overdue()),
    }


def _seconds(value):
    return round(value.total_seconds(), 1) if value is not None else None


def _pct(met, measurable):
    return round(met / measurable * 100, 1) if measurable else None


def _report(row: dict) -> dict:
    """Turn one row of raw aggregates into the shape that is reported.

    Durations become seconds, met-of-measurable pairs become percentages, and
    `missed` is named: a settled ticket that finished after its target. `met`,
    `measurable`, `settled_rated` and `overdue_raised` stay for the server's own
    sentences; `public` strips them before a row is served.
    """
    met = row["met"] = row.pop("resolution_sla_met")
    measurable = row["measurable"] = row.pop("resolution_sla_measurable")
    row["missed"] = measurable - met
    row["resolution_sla_pct"] = _pct(met, measurable)
    # Completion is how much of the period's work is finished; the SLA
    # percentage is how much of the finished work was on time.
    row["completion_pct"] = _pct(row["settled"], row["total"])
    row["response_sla_pct"] = _pct(
        row.pop("response_sla_met"), row.pop("response_sla_measurable")
    )
    row["resolution_seconds_avg"] = _seconds(row["resolution_seconds_avg"])
    row["response_seconds_avg"] = _seconds(row["response_seconds_avg"])
    row["rating_avg"] = round(row["rating_avg"], 2) if row["rating_avg"] else None
    return row


# The figures `_report` keeps for the server and no endpoint serves.
PRIVATE = ("met", "measurable", "settled_rated", "overdue_raised")


def public(row: dict) -> dict:
    """A totals or breakdown row without its PRIVATE figures."""
    return {k: v for k, v in row.items() if k not in PRIVATE}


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


def _keys(dimensions) -> dict:
    """Each dimension's value and name, as key and label, then key_2 and label_2."""
    keys = {}
    for index, name in enumerate(dimensions):
        key_expr, label_expr, _ = DIMENSIONS[name]
        suffix = "" if index == 0 else f"_{index + 1}"
        keys[f"key{suffix}"], keys[f"label{suffix}"] = key_expr, label_expr
    return keys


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

    return [
        _report(row)
        for row in measured(rows)
        .values(**_keys(dimensions))
        .annotate(**_figure_set())
        # Replaces the scope's `-updated_at`, which would join the GROUP BY and split each bucket per ticket.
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
    trades the held tickets are in, most first. A snapshot, never windowed; `holds`
    reads the period's holds from the trail.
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


def holds(qs, window: dict) -> list:
    """The holds placed in the window, a row per reason, most first: how many, how many
    were released and how long those lasted on average, how many were still held when the
    window ended, and the trades they were in.

    A hold is the trail row that put a ticket on hold (`hold_reason`); it ends at the
    ticket's next move out of `pending`: work resumed, the job resolved, or its reason changed.
    """
    after = Q(created_at__gt=OuterRef("created_at")) | Q(created_at=OuterRef("created_at"), id__gt=OuterRef("id"))
    released = (
        TicketLog.objects.filter(
            after, ticket=OuterRef("ticket"), event_type__in=("status_changed", "resolved"), from_value="pending"
        )
        .order_by("created_at", "id")
        .values("created_at")[:1]
    )
    placed = (
        TicketLog.objects.filter(
            ticket__in=qs.order_by().values("pk"),
            created_at__gte=window["from"],
            created_at__lte=window["to"],
        )
        .exclude(hold_reason="")
        .annotate(released_at=Subquery(released))
        .values("hold_reason", "created_at", "released_at", trade=F("ticket__trade__name"))
        .order_by()
    )
    rows = {}
    for hold in placed:
        row = rows.setdefault(hold["hold_reason"], {"placed": 0, "lengths": [], "trades": {}})
        row["placed"] += 1
        if hold["released_at"] is not None and hold["released_at"] <= window["to"]:
            row["lengths"].append(hold["released_at"] - hold["created_at"])
        row["trades"][hold["trade"]] = row["trades"].get(hold["trade"], 0) + 1
    return sorted(
        (
            {
                "key": key,
                "label": PENDING_REASON_LABELS[key],
                "placed": row["placed"],
                "released": len(row["lengths"]),
                "still_held": row["placed"] - len(row["lengths"]),
                "held_seconds_avg": (
                    _seconds(sum(row["lengths"], timedelta()) / len(row["lengths"])) if row["lengths"] else None
                ),
                "trades": [
                    {"label": label, "total": n}
                    for label, n in sorted(row["trades"].items(), key=lambda t: (-t[1], t[0]))
                ],
            }
            for key, row in rows.items()
        ),
        key=lambda r: (-r["placed"], r["label"]),
    )


def _live_figures() -> dict:
    return {
        "open_now": Count("id"),
        "waiting": Count("id", filter=Q(status="open")),
        "with_technician": Count("id", filter=Q(status__in=("assigned", "in_progress"))),
        "on_hold": Count("id", filter=Q(status="pending")),
        "overdue": Count("id", filter=q_overdue()),
        "at_hod": Count("id", filter=Q(current_level="hod")),
        "live_assigned": Count("id", filter=Q(assigned_to__isnull=False)),
    }


def snapshot(qs, dimensions) -> list:
    """Live work right now, cut by one or two dimensions, keyed like `group`.

    Never windowed, like `open_backlog`: what is open, overdue, with the HOD or
    still unassigned describes now. `live_assigned` is what technicians hold.
    """
    return list(
        qs.filter(status__in=ACTIVE_STATUSES)
        .values(**_keys(dimensions))
        .annotate(**_live_figures())
        # Clears the scope queryset's ordering; see `group`.
        .order_by()
    )


def live(qs) -> dict:
    """`snapshot`'s figures over the whole of `qs`."""
    return qs.filter(status__in=ACTIVE_STATUSES).order_by().aggregate(**_live_figures())


def working_links(campus_ids):
    """Every (campus, trade) link held by a technician who can still sign in."""
    from apps.accounts.models import TechnicianTrade

    return TechnicianTrade.objects.filter(campus_id__in=campus_ids, user__is_active=True)


def technicians_by(campus_ids, *fields) -> dict:
    """How many working technicians at `campus_ids` each value of `fields` has, each counted once.

    One field ("campus_id" or "trade_id") keys by its id; two key by the tuple of ids.
    """
    rows = (
        working_links(campus_ids)
        .values(*fields)
        .annotate(n=Count("user_id", distinct=True))
        .order_by()
    )
    return {(row[fields[0]] if len(fields) == 1 else tuple(row[f] for f in fields)): row["n"] for row in rows}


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


def lateness(qs, window: dict) -> float | None:
    """The median time past target, in seconds, of the tickets raised in the window that finished late."""
    late = (
        raised_in(qs, window)
        .filter(q_settled_with_due(), resolved_at__isnull=False, resolved_at__gt=F("resolution_due_at"))
        .order_by()
        .values_list("resolved_at", "resolution_due_at")
    )
    spans = [(resolved - due).total_seconds() for resolved, due in late]
    return round(statistics.median(spans), 1) if spans else None


def oldest_overdue(qs) -> float | None:
    """How long, in seconds, the longest-overdue live ticket has been past its target. Not windowed."""
    now = timezone.now()
    due = qs.filter(q_overdue(now)).order_by().aggregate(earliest=Min("resolution_due_at"))["earliest"]
    return round((now - due).total_seconds(), 1) if due else None


def outcomes_by_month(qs, window: dict) -> list:
    """Per Kenyan month of the window, empty ones too: tickets raised, and of those, how many finished on and past target.

    `missed` is measurable less met, as `_report` counts it, so a month's share and the period's agree.
    """
    rows = (
        raised_in(qs, window)
        .annotate(month=TruncMonth("created_at", tzinfo=REPORT_TZ))
        .values("month")
        .annotate(total=Count("id"), met=Count("id", filter=q_met()), measurable=Count("id", filter=q_settled_with_due()))
        # Clears the scope queryset's ordering; see `group`.
        .order_by("month")
    )
    counted = {r["month"]: r for r in rows}
    month = timezone.localtime(window["from"], REPORT_TZ).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    end = timezone.localtime(window["to"], REPORT_TZ)
    months = []
    while month <= end:
        r = counted.get(month, {"total": 0, "met": 0, "measurable": 0})
        months.append({"month": month, "total": r["total"], "met": r["met"], "missed": r["measurable"] - r["met"],
                       "resolution_sla_pct": _pct(r["met"], r["measurable"])})
        month = (month + timedelta(days=32)).replace(day=1)
    return months


# A repeat is the same issue at the same place within this many days of the one before.
REPEAT_DAYS = 90


def span_words(count: int, days: int) -> str:
    """A repeat case as the reports say it: "5 times in 74 days", "3 times in 1 day", "3 times on one day"."""
    return f"{count} times on one day" if days == 0 else f"{count} times in {days} day{'' if days == 1 else 's'}"


def repeats(qs, window: dict, at_least: int) -> dict:
    """The repeat jobs raised in the window, and the cases of `at_least` jobs at one place within REPEAT_DAYS.

    A place is the facility, its location_detail without case or spacing, and the issue; a job raised before
    the last one there was repaired is the same occurrence. Returns {ids, by_facility, cases}, cases most
    repeated first.
    """
    span = timedelta(days=REPEAT_DAYS)
    rows = (
        qs.filter(created_at__gte=window["from"] - span, created_at__lte=window["to"], facility__isnull=False)
        .order_by("created_at", "id")
        .values("id", "facility_id", "location_detail", "service_item_id", "trade__code", "created_at", "resolved_at")
    )
    places: dict = {}
    for row in rows:
        place = (row["facility_id"], " ".join(row["location_detail"].lower().split()), row["service_item_id"])
        jobs = places.setdefault(place, [])
        # A job raised before the last one at the place was repaired reports the same fault again: one occurrence.
        last = jobs[-1] if jobs else None
        if last is None or (last["resolved_at"] is not None and last["resolved_at"] <= row["created_at"]):
            jobs.append(row)
        elif row["resolved_at"] is not None and (last["resolved_at"] is None or row["resolved_at"] > last["resolved_at"]):
            last["resolved_at"] = row["resolved_at"]
    ids, by_facility, cases = set(), {}, []
    for (facility_id, location, item_id), jobs in places.items():
        for i, job in enumerate(jobs):
            if job["created_at"] >= window["from"] and i and job["created_at"] - jobs[i - 1]["created_at"] <= span:
                ids.add(job["id"])
                by_facility[facility_id] = by_facility.get(facility_id, 0) + 1
        # A place's jobs part into runs wherever REPEAT_DAYS pass with none; each run is its own case.
        runs, run = [], [jobs[0]]
        for prev, job in zip(jobs, jobs[1:]):
            if job["created_at"] - prev["created_at"] > span:
                runs.append(run)
                run = []
            run.append(job)
        runs.append(run)
        for run in runs:
            best = None
            for i, job in enumerate(run):
                if job["created_at"] < window["from"]:
                    continue
                within = [j for j in run[: i + 1] if job["created_at"] - j["created_at"] <= span]
                if len(within) >= at_least and (best is None or len(within) >= len(best)):
                    best = within
            if best:
                cases.append({
                    "facility_id": facility_id, "location": " ".join(best[-1]["location_detail"].split()),
                    "service_item_id": item_id, "trade_code": best[-1]["trade__code"], "count": len(best),
                    "days": (timezone.localtime(best[-1]["created_at"], REPORT_TZ).date()
                             - timezone.localtime(best[0]["created_at"], REPORT_TZ).date()).days,
                    "last": best[-1]["created_at"],
                })
    cases.sort(key=lambda c: (-c["count"], -c["last"].timestamp()))
    return {"ids": ids, "by_facility": by_facility, "cases": cases}


def _month_starts(end, months: int) -> list:
    """The first instant of each of the `months` Kenyan months up to and including `end`'s, oldest first."""
    starts = [timezone.localtime(end, REPORT_TZ).replace(day=1, hour=0, minute=0, second=0, microsecond=0)]
    for _ in range(months - 1):
        starts.insert(0, (starts[0] - timedelta(days=1)).replace(day=1))
    return starts


def month_names(end, months: int) -> list:
    """The names of the months `monthly_by` counts, oldest first: "August", "September"."""
    return [f"{start:%B}" for start in _month_starts(end, months)]


def monthly_by(qs, end, months: int, dimension: str) -> dict:
    """Tickets raised in each of the `months` Kenyan months up to and including `end`'s, per key of `dimension`:
    {key: [oldest month's count, ..., newest's]}."""
    starts = _month_starts(end, months)
    rows = (
        qs.filter(created_at__gte=starts[0], created_at__lte=end)
        .annotate(month=TruncMonth("created_at", tzinfo=REPORT_TZ))
        .values("month", key=DIMENSIONS[dimension][0])
        .annotate(total=Count("id"))
        .order_by()
    )
    counts: dict = {}
    for r in rows:
        counts.setdefault(r["key"], [0] * months)[starts.index(r["month"])] = r["total"]
    return counts
