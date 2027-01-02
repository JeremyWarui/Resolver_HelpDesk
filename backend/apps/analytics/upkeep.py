"""What the admin has to put right, and whether the parts of Resolver that run on their own are running."""

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db.models import Count, Exists, OuterRef, Q

from apps.accounts.identity import display_name
from apps.accounts.models import RoleAssignment, TechnicianTrade
from apps.accounts.serializers import account_problems
from apps.org.models import Campus, ServiceItem
from apps.tickets.escalation import schedule_state
from apps.tickets.models import ACTIVE_STATUSES

from .cover import gaps

HEADS = {"hos": "HOS", "hod": "HOD"}


def build(qs, campus_ids) -> dict:
    """The admin's list of fixes, and the state of the escalation check, emails and the catalogue."""
    state, last = schedule_state()
    return {
        "fixes": [*_left_behind(qs), *_accounts(), *_nobody(qs, campus_ids), *_empty_posts()],
        "escalation": {
            "state": state,
            "last_run_at": last.finished_at if last else None,
            "every_minutes": settings.ESCALATION_INTERVAL_MINUTES,
        },
        "emails_on": bool(settings.EMAIL_HOST),
        "issues": ServiceItem.objects.filter(is_active=True).count(),
    }


def _fix(kind, title, line, **about) -> dict:
    return {"kind": kind, "title": title, "line": line, **about}


def _left_behind(qs) -> list:
    """Live jobs still with someone who cannot work them: their account is off, or they no longer cover the
    job's section at its campus."""
    User = get_user_model()
    covers = TechnicianTrade.objects.filter(
        user=OuterRef("assigned_to"), campus=OuterRef("requester_campus"), trade=OuterRef("trade"))
    stray = (
        qs.filter(status__in=ACTIVE_STATUSES, assigned_to__isnull=False)
        .filter(Q(assigned_to__is_active=False) | ~Exists(covers))
        .order_by().values("assigned_to").annotate(jobs=Count("id"))
    )
    jobs = {row["assigned_to"]: row["jobs"] for row in stray}
    people = User.objects.filter(pk__in=jobs).order_by("first_name", "last_name")
    return [_fix("left_behind", "Jobs left behind", display_name(p), user=p.pk, jobs=jobs[p.pk]) for p in people]


def _accounts() -> list:
    """The accounts that can sign in and cannot do their part."""
    people = (
        get_user_model().objects.filter(is_active=True)
        .filter(Q(campus=None) | Q(role_assignment__role="technician", technician_trades=None))
        .select_related("role_assignment").prefetch_related("technician_trades")
        .distinct().order_by("first_name", "last_name")
    )
    return [
        _fix("account", problem["label"], display_name(person), user=person.pk)
        for person in people for problem in account_problems(person)
    ]


def _nobody(qs, campus_ids) -> list:
    return [
        _fix("gap", "No technician", f"{gap['trade']}, {gap['campus']}", campus=gap["campus_id"], trade=gap["trade_id"])
        for gap in gaps(qs, campus_ids) if gap["open"]
    ]


def _empty_posts() -> list:
    filled = set(
        RoleAssignment.objects.filter(role__in=HEADS, user__is_active=True).values_list("campus_id", "role")
    )
    return [
        _fix("post", f"No {title}", campus.name, campus=campus.pk, role=role)
        for campus in Campus.objects.order_by("name") for role, title in HEADS.items()
        if (campus.pk, role) not in filled
    ]
