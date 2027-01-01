"""Seed the Maintenance Helpdesk. Idempotent on natural keys; demo tickets are
skipped entirely if any already exist.

    SEED_DEFAULT_PASSWORD='…' python manage.py seed
    SEED_DEFAULT_PASSWORD='…' python manage.py seed --no-demo   # structure only
"""

import os
from collections import Counter, defaultdict
from datetime import timedelta
from typing import NamedTuple

from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import make_password
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.accounts.identity import local_part
from apps.accounts.models import CAMPUS_ROLES, ROLE_CHOICES
from apps.accounts.posts import assign_role
from apps.common.demo_data import (
    CAMPUSES,
    DEMO_TICKET_COUNT,
    DEMO_WINDOW_DAYS,
    FACILITIES,
    MIN_DEMO_TICKETS,
    MULTI_TRADE_TECHNICIANS,
    READ_AFTER_DAYS,
    REQUESTER_NAMES,
    SUPERVISORS,
    SYSTEM_FEEDBACK,
    TECHNICIAN_NAMES,
    TRADE_STAFFING,
    TRADES,
    Person,
)
from apps.common.demo_tickets import DemoTickets
from apps.notifications import mailing
from apps.notifications.models import Notification, SystemFeedback
from apps.org.models import Campus, Facility, Trade, ensure_facility_types, ensure_priorities
from apps.tickets.models import Ticket, TicketComment, TicketLog
from apps.tickets.phone import normalise_phone

User = get_user_model()


class Login(NamedTuple):
    """A seeded account as the closing list of demo logins shows it."""

    role: str
    campus_code: str
    email: str


class Command(BaseCommand):
    help = "Seed the Maintenance Helpdesk (idempotent)."

    def add_arguments(self, parser):
        parser.add_argument(
            "--no-demo",
            action="store_true",
            help="Seed structure and accounts only — no demo tickets.",
        )
        parser.add_argument(
            "--tickets",
            type=int,
            default=DEMO_TICKET_COUNT,
            help=f"How many demo tickets to raise, every one on a job card (default {DEMO_TICKET_COUNT}).",
        )

    def handle(self, *args, **options):
        password = os.getenv("SEED_DEFAULT_PASSWORD")
        if not password:
            raise CommandError(
                "SEED_DEFAULT_PASSWORD is not set. Refusing to create accounts "
                "with a password from source control."
            )

        if options["tickets"] < MIN_DEMO_TICKETS:
            raise CommandError(f"--tickets must be at least {MIN_DEMO_TICKETS}: the repeat faults alone take that many.")
        # Every demo account shares the one password, so it is hashed once.
        password_hash = make_password(password)
        self._usernames = set()
        self._roster = []

        # The demo's history is made up: its messages are written, never emailed.
        with transaction.atomic(), mailing.muted():
            priorities, campuses, trades = self._seed_structure()
            # The issue catalogue, as the admin imports it; demo jobs are raised on its problems.
            call_command("import_catalogue", stdout=self.stdout)
            posts, requesters = self._seed_people(campuses, trades, password_hash)

            if options["no_demo"]:
                self.stdout.write("  Demo tickets: skipped (--no-demo)")
            else:
                self._seed_demo_tickets(campuses, trades, requesters, priorities, posts, options["tickets"])
                self._run_escalations()
                self._mark_old_notifications_read()
                self._stamp_updated_at()
                self._seed_system_feedback()

        self._print_demo_logins()
        self.stdout.write(self.style.SUCCESS("Seed complete."))

    def _print_demo_logins(self):
        """One account per role. Sign-in is by email and the addresses are
        people's names, so the role is not guessable from the address."""
        self.stdout.write("")
        self.stdout.write("  Demo logins (password: $SEED_DEFAULT_PASSWORD)")
        for role, _ in reversed(ROLE_CHOICES):
            logins = [login for login in self._roster if login.role == role]
            if not logins:
                continue
            # Prefer Nairobi: it is the campus every other demo path starts from.
            login = next((x for x in logins if x.campus_code == "NRB"), logins[0])
            self.stdout.write(f"    {role:<11}{login.campus_code:<5}{login.email}")
        self.stdout.write(
            "    Every account is first.last@ksg.ac.ke — the Users page lists the rest."
        )

    def _run_escalations(self):
        """Let the escalation engine act on the demo data it just inherited.

        Escalation is automatic: a ticket whose active time passes its
        priority's threshold climbs technician → HOS → HOD. This runs the real
        engine, so the demo shows what production would have done.

        Each pass moves a ticket one level, as the scheduled check does, so it runs
        until nothing moves: the backlog it inherits has been waiting for weeks.
        """
        from apps.tickets.escalation import run_escalations

        moves = 0
        while moved := run_escalations():
            moves += moved
        self._date_escalations()
        self.stdout.write(f"  Escalations: {moves} level change(s) applied")

    @staticmethod
    def _date_escalations():
        """Move each escalation, and its messages, to when the ticket crossed the threshold.

        The engine stamps what it does with the moment it runs, which for
        inherited demo work would put every escalation at the seed's own time.
        Each step tells whoever holds the level, and the technician where it went.
        """
        from apps.tickets.escalation import thresholds

        now = timezone.now()
        steps = TicketLog.objects.filter(event_type="escalated").select_related(
            "ticket__priority"
        )
        for log in steps:
            ticket = log.ticket
            minutes = dict(thresholds(ticket.priority))[log.to_value]
            when = min(
                ticket.clock_started_at + ticket.accumulated_pause + timedelta(minutes=minutes),
                now,
            )
            TicketLog.objects.filter(pk=log.pk).update(created_at=when)
            Notification.objects.filter(
                Q(user=log.level_user) | Q(body__startswith=f"Now with the {log.to_value.upper()}"),
                ticket=ticket, event_type="ticket_escalated",
            ).update(created_at=when)

    def _stamp_updated_at(self):
        """Set each ticket's updated_at, an auto_now column, to its last trail event."""
        from django.db.models import Max, OuterRef, Subquery

        last = (
            TicketLog.objects.filter(ticket=OuterRef("pk"))
            .order_by()
            .values("ticket")
            .annotate(at=Max("created_at"))
            .values("at")
        )
        Ticket.objects.update(updated_at=Subquery(last))

    def _mark_old_notifications_read(self):
        """Mark messages older than READ_AFTER_DAYS read, as their recipients would have."""
        cutoff = timezone.now() - timedelta(days=READ_AFTER_DAYS)
        read = Notification.objects.filter(created_at__lt=cutoff).update(read=True)
        unread = Notification.objects.filter(read=False).count()
        self.stdout.write(f"  Notifications: {read} read, {unread} unread")

    def _seed_system_feedback(self):
        """A few things people have said about Resolver, some answered or closed."""
        if SystemFeedback.objects.exists():
            return
        now = timezone.now()
        for n, said in enumerate(SYSTEM_FEEDBACK, start=1):
            author = User.objects.get(email=f"{said.first}.{said.last}@ksg.ac.ke".lower())
            entry = SystemFeedback.objects.create(
                author=author,
                author_role=author.role_assignment.role,
                category=said.category,
                message=said.message,
                page=said.page,
                device=said.device,
                status=said.status,
                reply=said.reply,
            )
            sent = now - timedelta(days=n * 3, hours=n)
            SystemFeedback.objects.filter(pk=entry.pk).update(
                created_at=sent, replied_at=sent + timedelta(hours=5) if said.reply else None
            )
        self.stdout.write(f"  System feedback: {len(SYSTEM_FEEDBACK)}")

    def _seed_structure(self):
        """Create the reference data. Returns priorities by name, campuses and trades by code."""
        types = ensure_facility_types()
        self.stdout.write(f"  FacilityType: {len(types)}")
        priorities = ensure_priorities()
        self.stdout.write(
            f"  Priority: {len(priorities)} (a job opens at its issue's default, else Low)"
        )
        campuses = {}
        for name, code, location in CAMPUSES:
            campuses[code], _ = Campus.objects.get_or_create(
                code=code, defaults={"name": name, "location": location}
            )
        self.stdout.write(f"  Campus: {len(campuses)}")
        trades = {}
        for name, code in TRADES:
            trades[code], _ = Trade.objects.get_or_create(name=name, defaults={"code": code})
        self.stdout.write(f"  Trade: {len(trades)}")
        count = 0
        for campus_code, entries in FACILITIES.items():
            for name, type_code in entries:
                Facility.objects.get_or_create(
                    campus=campuses[campus_code],
                    name=name,
                    defaults={"facility_type": types[type_code]},
                )
                count += 1
        self.stdout.write(f"  Facility: {count}")
        return priorities, campuses, trades

    def _make_user(self, first, last, password_hash, campus=None):
        """Create a person from their name the way the admin creates one from an email: `first.last@ksg.ac.ke`,
        username derived back out of it. Two seeded people with one name would be one account, so that raises.
        """
        email = f"{first}.{last}@ksg.ac.ke".lower()
        username = local_part(email)
        if username in self._usernames:
            raise CommandError(
                f"Two seeded people are called {first} {last}: both would be "
                f"{email}, i.e. one account. Give one of them a different name."
            )
        self._usernames.add(username)

        user, created = User.objects.get_or_create(
            username=username,
            defaults={"first_name": first, "last_name": last, "email": email},
        )
        if created:
            user.password = password_hash
            # An obviously fake Kenyan mobile, through `normalise_phone` so the API would
            # take it. Every fifth account has none: a phone is optional.
            n = len(self._usernames)
            user.phone = normalise_phone(f"07{n:08d}") if n % 5 else ""
            user.save(update_fields=["password", "phone"])
        # The admin has no campus: they are not based at one.
        if campus is not None and user.campus_id != campus.pk:
            user.campus = campus
            user.save(update_fields=["campus"])
        return user

    @staticmethod
    def _people(campus_codes):
        """Every demo account as a Person, in creation order."""
        yield Person("System", "Administrator", None, "admin")
        yield Person("Wanjiku", "Kamau", None, "manager")
        yield from SUPERVISORS
        # One technician per staffed trade; a name is an account, so none is reused.
        names = iter(TECHNICIAN_NAMES)
        for campus_code, trade_codes in TRADE_STAFFING.items():
            for trade_code in trade_codes:
                first, last = next(names)
                yield Person(first, last, campus_code, "technician", (trade_code,))
        for campus_code, first, last, trade_codes in MULTI_TRADE_TECHNICIANS:
            yield Person(first, last, campus_code, "technician", trade_codes)
        for index, (first, last) in enumerate(REQUESTER_NAMES):
            campus_code = campus_codes[index % len(campus_codes)]
            yield Person(first, last, campus_code, "user")

    def _seed_people(self, campuses, trades, password_hash):
        """Create every demo account. Returns `({campus_code: [hod, hos]}, requesters)`."""
        posts = defaultdict(list)
        requesters = []
        count = Counter()
        for person in self._people(list(campuses)):
            campus = campuses[person.campus_code] if person.campus_code else None
            user = self._make_user(person.first, person.last, password_hash, campus)
            # The only writer of a role and of the TechnicianTrade links that pin a
            # technician to (campus, trade).
            assign_role(
                user,
                person.role,
                campus=campus if person.role in CAMPUS_ROLES else None,
                trades=[trades[code] for code in person.trade_codes],
            )
            campus_code = user.campus.code if user.campus else "-"
            self._roster.append(Login(person.role, campus_code, user.email))
            count[person.role] += 1
            if person.role in ("hod", "hos"):
                posts[person.campus_code].append(user)
            elif person.role == "user":
                requesters.append(user)
        self.stdout.write(f"  admin: {count['admin']}")
        self.stdout.write(f"  manager: {count['manager']} (director)")
        self.stdout.write(f"  hod: {count['hod']}   hos: {count['hos']}")
        self.stdout.write(f"  technician: {count['technician']}")
        self.stdout.write(f"  user: {count['user']}")
        return posts, requesters

    def _seed_demo_tickets(self, campuses, trades, requesters, priorities, posts, total):
        """Raise the demo's tickets, unless there are tickets already."""
        if Ticket.objects.exists():
            self.stdout.write("  Demo tickets: skipped (tickets already exist)")
            return
        demo = DemoTickets(campuses, trades, priorities, posts, requesters)
        raised = demo.raise_all(total)
        self.stdout.write(f"  Attachments: {demo.attach_photos()}")
        self.stdout.write(f"  Demo tickets: {raised} over the last {DEMO_WINDOW_DAYS} days")
        self.stdout.write(
            f"  Notifications: {Notification.objects.count()}   Comments: {TicketComment.objects.count()}"
        )
