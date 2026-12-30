"""Raises the demo's job cards and writes each job's history, the same every run."""

import io
import random
from collections import defaultdict
from datetime import timedelta

from django.core.files.base import ContentFile
from django.core.management.base import CommandError
from django.utils import timezone

from apps.accounts.models import TechnicianTrade
from apps.common.demo_data import (
    CARD_SIZES,
    CHRONIC_FAULTS,
    DEMO_WINDOW_DAYS,
    DESCRIPTIONS,
    LOCATION_DETAILS,
    SETTLED_AFTER_DAYS,
    STATUS_BY_AGE,
    TRADE_STAFFING,
)
from apps.common.demo_history import DemoHistory
from apps.org.models import Facility, ServiceItem
from apps.tickets.models import PENDING_REASON_CODES, TERMINAL_STATUSES, JobCard, Ticket, TicketAttachment

DAY = 24 * 60


class DemoTickets:
    """The demo's tickets, drawn from one fixed seed: the order of the draws decides the data, so keep it.

    `campuses`, `trades` and `priorities` are by code or name; `posts` is {campus code: [hod, hos]}.
    """

    def __init__(self, campuses, trades, priorities, posts, requesters):
        self.campuses, self.trades, self.priorities, self.posts = campuses, trades, priorities, posts
        self.rng, self.now = random.Random(20260808), timezone.now()
        self.problems = demo_problems(trades)
        self.requesters = defaultdict(list)
        for user in requesters:
            self.requesters[user.campus.code].append(user)
        # Every list a draw picks from is in pk order, so any database gives the same data.
        self.facilities = defaultdict(list)
        for facility in Facility.objects.select_related("facility_type", "campus").order_by("pk"):
            self.facilities[facility.campus.code].append(facility)
        self.technicians = defaultdict(list)
        for link in TechnicianTrade.objects.select_related("user", "campus", "trade").order_by("pk"):
            self.technicians[(link.campus.code, link.trade.code)].append(link.user)
        self.staffed = [(campus, trade) for campus, codes in TRADE_STAFFING.items() for trade in codes]
        self.unstaffed = [(c, t) for c in campuses for t in trades if (c, t) not in self.staffed]

    def raise_all(self, total) -> int:
        """Raise exactly `total` tickets: the repeat faults, then job cards. Returns how many."""
        raised = self._raise_chronic_faults()
        index = 0
        while raised < total:
            raised += self._raise_card(index, most=total - raised)
            index += 1
        return raised

    def _raise_chronic_faults(self) -> int:
        """The same fault two or three times at each building in CHRONIC_FAULTS. Returns how many."""
        raised = 0
        for campus_code, problem_code, facility_name in CHRONIC_FAULTS:
            trade_code = problem_code.split("-")[0]
            problem = next(p for p in self.problems[trade_code] if p.code == problem_code)
            facility = next(f for f in self.facilities[campus_code] if f.name == facility_name)
            for _ in range(self.rng.randint(2, 3)):
                requester = self.rng.choice(self.requesters[campus_code])
                age = self._age_minutes()
                work = self._work(age, campus_code, trade_code)
                self._raise_job(self._new_card(requester, age), 1, problem, facility, *work)
                raised += 1
        return raised

    def _raise_card(self, index, most) -> int:
        """Raise the `index`th card, of at most `most` jobs. Returns how many it carries."""
        rng = self.rng
        # Every third card is from the last three days, so a small demo still has live work.
        age = rng.randint(30, 3 * DAY) if index % 3 == 0 else self._age_minutes()
        # Every fourth of those is in trades nobody covers, so some work waits for a technician.
        uncovered = index % 12 == 3 and self.unstaffed and age < SETTLED_AFTER_DAYS * DAY
        pairs = self.unstaffed if uncovered else self.staffed
        campus_code, _ = rng.choice(pairs)
        # One card in eight is from the campus's HOD or HOS: everyone raises tickets.
        people = self.posts[campus_code] if index % 8 == 3 else self.requesters[campus_code]
        card = self._new_card(rng.choice(people), age)

        jobs = min(rng.choice(CARD_SIZES), most)
        trade_codes = [trade for campus, trade in pairs if campus == campus_code]
        facility = self._pick_facility(self.facilities[campus_code])
        for n in range(1, jobs + 1):
            trade_code = rng.choice(trade_codes)
            problems = self.problems[trade_code]
            work = self._work(age, campus_code, trade_code)
            # Most of a card is one building; now and then a job is in another.
            if n > 1 and rng.random() < 0.3:
                facility = self._pick_facility(self.facilities[campus_code])
            if not offered_at(problems, facility):
                # Nothing of this trade's is offered there (no painting on a field): another building.
                facility = self._pick_facility([f for f in self.facilities[campus_code] if offered_at(problems, f)])
            self._raise_job(card, n, rng.choice(offered_at(problems, facility)), facility, *work)
        return jobs

    def _new_card(self, requester, age_minutes):
        """A job card sent `age_minutes` ago."""
        card = JobCard.objects.create(
            raised_by=requester, requester_campus=requester.campus, contact_phone=requester.phone,
        )
        card.created_at = self.now - timedelta(minutes=age_minutes)
        card.save(update_fields=["created_at"])
        return card

    def _raise_job(self, card, n, problem, facility, status, technician, priority):
        """Raise job `n` on the card, and write the history its status implies."""
        raised_at = card.created_at
        description = self.rng.choice(DESCRIPTIONS[problem.code])
        response_due_at, resolution_due_at = priority.due_dates(raised_at)
        ticket = Ticket.objects.create(
            job_card=card,
            ticket_no=f"{card.card_no}/{n}",
            raised_by=card.raised_by,
            requester_campus=card.requester_campus,
            service_item=problem,
            trade=problem.trade,
            priority=priority,
            assigned_to=None if status == "open" else technician,
            facility=facility,
            location_detail=LOCATION_DETAILS[facility.facility_type.code](self.rng),
            description=description,
            contact_phone=card.contact_phone,
            status=status,
            # A held job always has a reason; `DemoHistory` draws the real one.
            pending_reason=PENDING_REASON_CODES[0] if status == "pending" else "",
            clock_started_at=raised_at,
            response_due_at=response_due_at,
            resolution_due_at=resolution_due_at,
        )
        # `created_at` is set to now on its own.
        Ticket.objects.filter(pk=ticket.pk).update(created_at=raised_at)
        ticket.refresh_from_db()
        _, hos = self.posts[card.requester_campus.code]
        DemoHistory(ticket, technician, hos, self.rng, self.now).write()

    def _work(self, age_minutes, campus_code, trade_code) -> tuple:
        """Where a job this old stands: its status, who has it and its priority. One nobody covers stays open."""
        days = age_minutes / DAY
        weights = next(w for limit, w in STATUS_BY_AGE if limit is None or days < limit)
        status = self._draw(weights)
        candidates = self.technicians.get((campus_code, trade_code))
        technician = self.rng.choice(candidates) if candidates else None
        if technician is None:
            status = "open"
        return status, technician, self._priority(status)

    def _priority(self, status):
        """Low until the HOS sets it. Urgent work is cleared first, so little that is live is High or Critical."""
        if status == "open":
            return self.priorities["Low"]
        weights = [40, 35, 18, 7] if status in TERMINAL_STATUSES else [80, 15, 4, 1]
        return self.priorities[self._draw(dict(zip(["Low", "Medium", "High", "Critical"], weights)))]

    def _draw(self, weights):
        """One key of {choice: weight}."""
        return self.rng.choices(list(weights), weights=list(weights.values()))[0]

    def _age_minutes(self) -> int:
        """How long ago a ticket was raised: densest now, thinning smoothly back over the demo's window."""
        days = min(self.rng.expovariate(1 / 20), DEMO_WINDOW_DAYS)
        return max(int(days * DAY), 30)

    def _pick_facility(self, facilities):
        """One of the campus's facilities, the first few more often, so the facility chart is not flat."""
        weights = [4 if i < 2 else 2 if i < 5 else 1 for i in range(len(facilities))]
        return self.rng.choices(facilities, weights=weights)[0]

    def attach_photos(self) -> int:
        """Put a drawn picture on every twelfth ticket, as its site photo. Returns how many."""
        tickets = Ticket.objects.select_related("service_item__item").order_by("pk")[::12]
        for ticket in tickets:
            attachment = TicketAttachment(
                ticket=ticket, original_name=f"{ticket.ticket_no.lower()}-site-photo.jpg", mime_type="image/jpeg",
            )
            photo = ContentFile(self._photo(f"{ticket.ticket_no}\n{ticket.service_item.label}"))
            attachment.file.save(f"{ticket.ticket_no}.jpg", photo, save=False)
            attachment.save()
            TicketAttachment.objects.filter(pk=attachment.pk).update(
                created_at=ticket.created_at + timedelta(minutes=self.rng.randint(1, 240))
            )
        return len(tickets)

    def _photo(self, caption) -> bytes:
        from PIL import Image, ImageDraw

        image = Image.new("RGB", (640, 480), self.rng.choice(["#8b5e34", "#4a5568", "#7b3f3f", "#3f5a4a"]))
        ImageDraw.Draw(image).text((24, 24), caption)
        out = io.BytesIO()
        image.save(out, format="JPEG", quality=70, optimize=True)
        return out.getvalue()


def demo_problems(trades) -> dict:
    """The catalogue's problems named in DESCRIPTIONS, by trade code, each with the facility types it is offered at."""
    found = (
        ServiceItem.objects.filter(code__in=DESCRIPTIONS, is_active=True)
        .select_related("item", "trade").prefetch_related("item__facility_types").order_by("pk")
    )
    missing = set(DESCRIPTIONS) - {p.code for p in found}
    if missing:
        raise CommandError(f"The demo's DESCRIPTIONS names problems the catalogue lacks: {sorted(missing)}.")
    by_trade = defaultdict(list)
    for problem in found:
        problem.shown_in = {t.code for t in problem.item.facility_types.all()}
        by_trade[problem.trade.code].append(problem)
    return by_trade


def offered_at(problems, facility) -> list:
    """The problems offered at the facility's type, as the request sheet lists them."""
    return [p for p in problems if facility.facility_type.code in p.shown_in]
