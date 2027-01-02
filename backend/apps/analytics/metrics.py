"""
Every figure the reports show, computed once over a scoped Ticket queryset. A
window filters on `created_at`; `open_backlog`, `overdue`, `snapshot` and
`bottlenecks` describe now and take none. Durations are seconds.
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
# A share on time is judged on this many resolved jobs, so one late job in a quiet month is not news.
JUDGED_FROM = 10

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
    "priority": (F("priority__id"), F("priority__name"), None),
}


# ─── The window ─────────────────────────────────────────────────────────────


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


def last_days(days: int, now=None) -> dict:
    """The last `days` Kenyan days, today included, up to now."""
    now = now or timezone.now()
    midnight = timezone.localtime(now, REPORT_TZ).replace(hour=0, minute=0, second=0, microsecond=0)
    return {"from": midnight - timedelta(days=days - 1), "to": now}


def resolve_window(params) -> dict:
    """The period being reported on.

    `fy` (with `quarter`) wins over `days`; a bad value falls back to the default. A financial
    period still running counts up to now, and `window["period"]` keeps it whole.
    """
    now = timezone.now()
    period = _fiscal_period(params, now)
    if period:
        window = {"from": period["from"], "to": min(period["to"], now), "period": period}
    else:
        window = last_days(_days(params.get("days")), now)

    return window


def previous_window(window: dict) -> dict:
    """The window a report sets beside this one: the whole financial period before, or as much of it
    as this one has run, or else as many days just before, to the same hour of the last.
    """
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
            return {"from": start, "to": min(start + (window["to"] - window["from"]), end)}
        return {"from": start, "to": end, "whole_months": True}
    days = timedelta(days=(window["to"] - window["from"]).days + 1)
    return {"from": window["from"] - days, "to": window["to"] - days}


def _during(window, field) -> Q:
    return Q(**{f"{field}__gte": window["from"], f"{field}__lte": window["to"]})


def raised_in(qs, window):
    """Narrow to the tickets raised inside the window."""
    return qs.filter(_during(window, "created_at"))


def rated_in(qs, window):
    """Narrow to the tickets rated inside the window."""
    return qs.filter(_during(window, "rated_at"))


def raised_or_resolved_in(qs, window):
    """Narrow to the tickets raised or resolved inside the window."""
    return qs.filter(_during(window, "created_at") | _during(window, "resolved_at"))


STARS = (5, 4, 3, 2, 1)


def ratings(qs) -> dict:
    """How a set of tickets was rated: how many, the average, how many low, and how many at each star from five down."""
    rated = qs.filter(rating__isnull=False).order_by()
    average = rated.aggregate(average=Avg("rating"))["average"]
    by_star = dict(rated.values_list("rating").annotate(n=Count("id")).order_by())
    return {
        "count": sum(by_star.values()),
        "average": round(average, 2) if average is not None else None,
        "low": sum(n for stars, n in by_star.items() if stars <= LOW_STARS),
        "stars": [{"stars": s, "count": by_star.get(s, 0)} for s in STARS],
    }


# One or two stars is a low rating.
LOW_STARS = 2


def technician_ratings(qs) -> list:
    """A row per technician over rated tickets: how many, the average, and how many were low. Sorted by name."""
    rows = (
        qs.filter(rating__isnull=False, assigned_to__isnull=False)
        .order_by()
        .values("assigned_to_id")
        .annotate(
            name=_TECHNICIAN_NAME,
            count=Count("id"),
            average=Avg("rating"),
            low=Count("id", filter=Q(rating__lte=LOW_STARS)),
        )
    )
    return sorted(
        (
            {
                "id": r["assigned_to_id"],
                "full_name": r["name"],
                "count": r["count"],
                "average": round(r["average"], 2),
                "low": r["low"],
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
    """Attach the moment each ticket was first assigned.

    A subquery, not a join: a ticket with twelve trail rows must still count once.
    """
    first_assigned = (
        TicketLog.objects.filter(ticket=OuterRef("pk"), event_type="assigned")
        .order_by("created_at")
        .values("created_at")[:1]
    )
    return qs.annotate(first_assigned_at=Subquery(first_assigned))


def _figure_set(window) -> dict:
    """The figures every total and every breakdown row carries, defined once.

    Each thing counts when it happened: a ticket as raised in the window it was raised in, and as settled, on
    time or late in the window it was resolved in, so the weeks of a month add up to the month.
    """
    raised = _during(window, "created_at")
    settled = Q(status__in=TERMINAL_STATUSES) & _during(window, "resolved_at")
    rated = _during(window, "rated_at")
    return {
        "total": Count("id", filter=raised),
        # Raised in the window and not resolved yet.
        "open": Count("id", filter=raised & Q(status__in=ACTIVE_STATUSES)),
        "settled": Count("id", filter=settled),
        "escalated": Count("id", filter=raised & Q(current_level__in=ESCALATED_LEVELS)),
        "escalated_hos": Count("id", filter=raised & Q(current_level="hos")),
        "escalated_hod": Count("id", filter=raised & Q(current_level="hod")),
        # Holds come out: a job that waited three days on a part nobody could
        # supply did not take three days of anybody's work. Measured from the
        # clock's start, so a reopened ticket is timed on its latest attempt,
        # the same attempt its SLA outcome judges.
        "resolution_seconds_avg": Avg(
            _duration(F("resolved_at") - F("clock_started_at") - F("accumulated_pause")),
            filter=settled,
        ),
        "resolution_sla_measurable": Count("id", filter=settled & q_settled_with_due()),
        "resolution_sla_met": Count("id", filter=settled & q_met()),
        "rating_avg": Avg("rating", filter=rated),
        "rating_count": Count("rating", filter=rated),
        # The sum of the ratings, so `tenths` can round their average exactly.
        "stars": Sum("rating", filter=rated),
        "settled_rated": Count("id", filter=settled & Q(rating__isnull=False)),
        # Raised in the window, open past target now: late, with no outcome yet.
        "overdue_raised": Count("id", filter=raised & q_overdue()),
    }


def _seconds(value):
    return round(value.total_seconds(), 1) if value is not None else None


def _pct(met, measurable):
    return round(met / measurable * 100, 1) if measurable else None


def _report(row: dict) -> dict:
    """Turn one row of raw aggregates into the figures that are reported.

    Each page picks the ones it serves.
    """
    met = row["met"] = row.pop("resolution_sla_met")
    measurable = row["measurable"] = row.pop("resolution_sla_measurable")
    row["missed"] = measurable - met
    row["resolution_sla_pct"] = _pct(met, measurable)
    row["resolution_seconds_avg"] = _seconds(row["resolution_seconds_avg"])
    row["rating_avg"] = round(row["rating_avg"], 2) if row["rating_avg"] else None
    return row


def totals(qs, window: dict) -> dict:
    """The figures for the whole of the caller's scope over the window."""
    figures = _report(qs.aggregate(**_figure_set(window)))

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
    """The same figures, cut by one or two dimensions, a row for each with anything raised, resolved or rated.

    An unknown dimension comes back empty.
    """
    specs = [DIMENSIONS[d] for d in dimensions if d in DIMENSIONS]
    if not specs or len(specs) != len(dimensions):
        return []

    rows = qs.filter(_during(window, "created_at") | _during(window, "resolved_at") | _during(window, "rated_at"))
    for _, _, required in specs:
        if required:
            # A row missing the relation is a gap in the data, not a bucket
            # named "None": an unassigned ticket is not a technician's workload.
            rows = rows.filter(**{f"{required}__isnull": False})

    return [
        _report(row)
        for row in rows.values(**_keys(dimensions))
        .annotate(**_figure_set(window))
        # Replaces the scope's `-updated_at`, which would join the GROUP BY and split each bucket per ticket.
        .order_by("-total")
    ]


def bottlenecks(qs) -> list:
    """What is on hold right now, by reason, with the oldest hold in each and the
    trades the held tickets are in, most first. A snapshot, never windowed.
    """
    held = qs.filter(status="pending")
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
            "label": PENDING_REASON_LABELS[row["key"]],
            "total": row["total"],
            "since": row["since"],
            "trades": trades.get(row["key"], []),
        }
        for row in rows
    ]


def _live_figures() -> dict:
    return {
        "open_now": Count("id"),
        "waiting": Count("id", filter=Q(status="open")),
        "with_technician": Count("id", filter=Q(status__in=("assigned", "in_progress"))),
        "on_hold": Count("id", filter=Q(status="pending")),
        "overdue": Count("id", filter=q_overdue()),
    }


def snapshot(qs, dimensions) -> list:
    """Live work right now, cut by one or two dimensions, keyed like `group`.

    Never windowed, like `open_backlog`: what is open, overdue, on hold or
    still unassigned describes now.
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


def raised_and_resolved(qs, window: dict) -> dict:
    """Tickets raised, and tickets resolved whenever they were raised, over the window: {bucket, rows}.

    A row a Kenyan day for a month or less, a row for each seven days from the first for a quarter, and a row a
    month beyond that. Empty ones are zero.
    """
    first, last = (timezone.localtime(window[end], REPORT_TZ).date() for end in ("from", "to"))
    days = [first + timedelta(days=n) for n in range((last - first).days + 1)]
    bucket = "day" if len(days) <= 31 else "week" if len(days) <= 100 else "month"
    rows = {}
    counts = {field: _by_day(qs, window, moment) for field, moment in (("raised", "created_at"), ("resolved", "resolved_at"))}
    for n, day in enumerate(days):
        start = {"day": day, "week": days[n - n % 7], "month": max(day.replace(day=1), first)}[bucket]
        row = rows.setdefault(start, {"start": start.isoformat(), "raised": 0, "resolved": 0})
        for field, by_day in counts.items():
            row[field] += by_day.get(day, 0)
    return {"bucket": bucket, "rows": list(rows.values())}


def _by_day(qs, window, field) -> dict:
    """How many tickets have `field` on each Kenyan day of the window."""
    found = (
        qs.filter(**{f"{field}__gte": window["from"], f"{field}__lte": window["to"]})
        .annotate(day=TruncDay(field, tzinfo=REPORT_TZ))
        .values("day")
        .annotate(total=Count("id"))
        # Clears the scope queryset's ordering; see `group`.
        .order_by()
    )
    return {row["day"].date(): row["total"] for row in found}


def outcomes_by_month(qs, window: dict) -> list:
    """Per Kenyan month of the window, empty ones too: tickets raised, and tickets resolved on and past target.

    `missed` is measurable less met, as `_report` counts it, so a month's share and the period's agree.
    """
    def by_month(field, **figures):
        rows = (
            qs.filter(_during(window, field))
            .annotate(month=TruncMonth(field, tzinfo=REPORT_TZ))
            .values("month").annotate(**figures)
            # Clears the scope queryset's ordering; see `group`.
            .order_by("month")
        )
        return {row["month"]: row for row in rows}

    raised = by_month("created_at", total=Count("id"))
    settled = by_month("resolved_at", met=Count("id", filter=q_met()), measurable=Count("id", filter=q_settled_with_due()))
    month = timezone.localtime(window["from"], REPORT_TZ).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    end = timezone.localtime(window["to"], REPORT_TZ)
    months = []
    while month <= end:
        r = settled.get(month, {"met": 0, "measurable": 0})
        months.append({"month": month, "total": raised.get(month, {"total": 0})["total"], "met": r["met"], "missed": r["measurable"] - r["met"],
                       "resolution_sla_pct": _pct(r["met"], r["measurable"])})
        month = (month + timedelta(days=32)).replace(day=1)
    return months


# A repeat is the same issue at the same place within this many days of the one before.
REPEAT_DAYS = 90
REPEAT_SPAN = timedelta(days=REPEAT_DAYS)


def span_words(count: int, days: int) -> str:
    """A repeat case as the reports say it: "5 times in 74 days", "3 times in 1 day", "3 times on one day"."""
    return f"{count} times on one day" if days == 0 else f"{count} times in {days} day{'' if days == 1 else 's'}"


def repeats(qs, window: dict, at_least: int) -> dict:
    """The repeat jobs raised in the window by facility, and the cases of `at_least` jobs at one place within REPEAT_DAYS.

    A place is the facility, its location_detail without case or spacing, and the issue. Returns
    {by_facility, cases}: how many repeat jobs at each facility, and cases most repeated first.
    """
    by_facility, cases = {}, []
    for (facility_id, *_), jobs in _faults_by_place(qs, window).items():
        for before, job in zip(jobs, jobs[1:]):
            if job["created_at"] >= window["from"] and job["created_at"] - before["created_at"] <= REPEAT_SPAN:
                by_facility[facility_id] = by_facility.get(facility_id, 0) + 1
        for run in _runs(jobs):
            most = _most_within_span(run, window["from"])
            if len(most) >= at_least:
                cases.append(_repeat_case(most))
    cases.sort(key=lambda c: (-c["count"], -c.pop("last").timestamp()))
    return {"by_facility": by_facility, "cases": cases}


def _faults_by_place(qs, window) -> dict:
    """The jobs at each place, oldest first, each a new fault: a job raised before the last one there was
    repaired reports the same fault, which counts as repaired when the last of them is."""
    rows = (
        qs.filter(created_at__gte=window["from"] - REPEAT_SPAN, created_at__lte=window["to"])
        .order_by("created_at", "id")
        .values("id", "facility_id", "location_detail", "service_item_id", "created_at", "resolved_at")
    )
    places: dict = {}
    for job in rows:
        place = (job["facility_id"], " ".join(job["location_detail"].lower().split()), job["service_item_id"])
        faults = places.setdefault(place, [])
        if not faults or _repaired_by(faults[-1], job["created_at"]):
            faults.append(job)
        else:
            repairs = [moment for moment in (faults[-1]["resolved_at"], job["resolved_at"]) if moment]
            faults[-1]["resolved_at"] = max(repairs, default=None)
    return places


def _repaired_by(job, moment) -> bool:
    return job["resolved_at"] is not None and job["resolved_at"] <= moment


def _runs(jobs) -> list:
    """A place's jobs, parted wherever REPEAT_DAYS pass with none."""
    runs = [[jobs[0]]]
    for before, job in zip(jobs, jobs[1:]):
        if job["created_at"] - before["created_at"] > REPEAT_SPAN:
            runs.append([])
        runs[-1].append(job)
    return runs


def _most_within_span(run, since) -> list:
    """The most jobs of a run that fall within REPEAT_DAYS and end on one raised at or after `since`; the latest
    such on a tie."""
    most = []
    for i, job in enumerate(run):
        within = [j for j in run[: i + 1] if job["created_at"] - j["created_at"] <= REPEAT_SPAN]
        if job["created_at"] >= since and len(within) >= len(most):
            most = within
    return most


def _repeat_case(jobs) -> dict:
    first, last = jobs[0], jobs[-1]
    days = [timezone.localtime(job["created_at"], REPORT_TZ).date() for job in (first, last)]
    return {
        "facility_id": last["facility_id"], "location": " ".join(last["location_detail"].split()),
        "service_item_id": last["service_item_id"],
        "count": len(jobs), "days": (days[1] - days[0]).days, "last": last["created_at"],
    }
