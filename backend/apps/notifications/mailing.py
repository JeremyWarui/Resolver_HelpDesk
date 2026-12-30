"""Email copies of the notifications worth reaching someone outside the app.

A message is emailed once the transaction that wrote it commits, or once its hold for an undo ends.
`emailed_at` claims a row for one sender; `emailed` marks it done. What a failed send or a restart
leaves behind, `send_unsent` sends on a later escalation check: once the claim is `CLAIM_FOR` old, and
only within `RETRY_FOR`.
"""

import functools
import logging
import time
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import timedelta

from django.db import transaction
from django.db.models import Max, Q
from django.utils import timezone

from apps.accounts.identity import display_name
from apps.common import mail
from apps.notifications.models import Notification

logger = logging.getLogger(__name__)

# Work starting, a reopen and a close stay in the feed: the next email the
# reader cares about is the one that follows.
QUIET_MOVES = {"in_progress", "open", "closed"}

# How far back `send_unsent` looks; older news is no longer worth an email.
RETRY_FOR = timedelta(days=1)
# How long a claim stands before another sender may take it.
CLAIM_FOR = timedelta(minutes=10)
# How long a card's message waits before it is emailed, so jobs on the card
# moved one request after another (a technician resolving several) go as one.
CARD_SETTLE = timedelta(seconds=20)
# How many times a card's message waits again for a job that just joined it.
SETTLE_ROUNDS = 30
# How long past its hold `send_unsent` leaves a held message, so a server
# whose clock runs behind the sweeper's has finished any undo.
HELD_MARGIN = timedelta(minutes=5)

_MUTED = ContextVar("mailing_muted", default=False)
_GATHERED = ContextVar("mailing_gathered", default=None)


@contextmanager
def muted():
    """Write messages without emailing them, as the seed does for its made-up history."""
    token = _MUTED.set(True)
    try:
        yield
    finally:
        _MUTED.reset(token)


@contextmanager
def together():
    """Email every message written inside as one batch, on one thread, once the block ends and commits."""
    gathered = {"ids": [], "until": None}
    token = _GATHERED.set(gathered)
    try:
        yield
    finally:
        _GATHERED.reset(token)
        if gathered["ids"]:
            until = gathered["until"]
            transaction.on_commit(functools.partial(_after_commit, gathered["ids"], until, until is not None, False))


def queue(ids, until=None, card=False) -> None:
    """Email these messages once their transaction commits; held ones once `until` has passed.

    A `card` message waits until no job has joined it for `CARD_SETTLE`, so
    jobs on its card moved one request after another go as one email.
    """
    if not ids:
        return
    if _MUTED.get():
        Notification.objects.filter(pk__in=ids).update(emailed=True)
        return
    gathered = _GATHERED.get()
    if gathered is not None:
        gathered["ids"].extend(ids)
        if until is not None:
            gathered["until"] = max(until, gathered["until"] or until)
        return
    held = until is not None
    settle = card and not held
    if settle:
        until = timezone.now() + CARD_SETTLE
    transaction.on_commit(functools.partial(_after_commit, list(ids), until, held, settle))


def _after_commit(ids, until, held, settle):
    # The ticket change is committed by now; a failure here must not turn it into an error.
    try:
        if until is None:
            mail.in_background(send_due, ids)
        else:
            # A hold is a daemon: a server stopping need not wait it out; `send_unsent` sends it.
            mail.in_background(_send_when_due, ids, until, settle, daemon=held)
    except Exception:
        logger.exception("Emailing notifications %s failed", ids)


def _wait(seconds):
    time.sleep(seconds)


def _send_when_due(ids, until, settle=False):
    _wait(max(0.0, (until - timezone.now()).total_seconds()) + 0.5)
    for _ in range(SETTLE_ROUNDS if settle else 0):
        # A job joining the message bumps its `created_at`; wait until it has been quiet.
        last = Notification.objects.filter(pk__in=ids, emailed=False).aggregate(last=Max("created_at"))["last"]
        if last is None or last + CARD_SETTLE <= timezone.now():
            break
        _wait((last + CARD_SETTLE - timezone.now()).total_seconds() + 0.5)
    send_due(ids)


def send_due(ids, held_margin=timedelta(0)) -> None:
    """Claim and email each of these messages that is not done, claimed by another sender, or still held."""
    now = timezone.now()
    outgoing, done = [], []
    # Only rows still under this claim: one a job joined since is the merge's to send.
    for row in Notification.objects.filter(pk__in=_claim(ids, now, held_margin), emailed_at=now).select_related("user", "actor"):
        if not _worth_an_email(row):
            done.append(row.pk)
            continue
        try:
            outgoing.append((row.pk, _compose(row)))
        except Exception:
            logger.exception("Building the email for notification %s failed", row.pk)
            done.append(row.pk)
    failed = mail.deliver([message for _, message in outgoing], "notification email(s)")
    done += [pk for pk, message in outgoing if not any(message is f for f in failed)]
    # A job joining since the read clears the claim, so that version is emailed too.
    Notification.objects.filter(pk__in=done, emailed_at=now).update(emailed=True)


def _claim(ids, now, held_margin) -> list:
    """Mark the messages that are due as this sender's, one at a time, and return the ones it got.

    Claimed before they are read, so a job merged into a card's message after that clears the claim
    and is emailed again.
    """
    unclaimed = Q(emailed_at__isnull=True) | Q(emailed_at__lt=now - CLAIM_FOR)
    released = Q(held_until__isnull=True) | Q(held_until__lte=now - held_margin)
    due = Notification.objects.filter(unclaimed, released, emailed=False)
    candidates = list(due.filter(pk__in=ids).values_list("pk", flat=True))
    return [pk for pk in candidates if due.filter(pk=pk).update(emailed_at=now)]


def _worth_an_email(row) -> bool:
    quiet = row.event_type == "ticket_status_changed" and row.to_status in QUIET_MOVES
    return not quiet and row.user.is_active and bool(row.user.email)


def send_unsent() -> None:
    """Email what a failed send, a restart or a frozen thread left unsent from the last day."""
    since = timezone.now() - RETRY_FOR
    send_due(list(Notification.objects.filter(emailed=False, created_at__gte=since).values_list("pk", flat=True)),
             held_margin=HELD_MARGIN)


def _compose(row):
    jobs = row.jobs if len(row.jobs) > 1 else []
    note = row.note or (row.jobs[0]["note"] if len(row.jobs) == 1 else "")
    return mail.compose(
        "notification", row.user.email, row.title,
        name=row.user.first_name or display_name(row.user),
        title=row.title, body=row.body, note=note,
        note_by=display_name(row.actor) if note and row.actor_id else "",
        jobs=jobs, button_url=mail.app_url("/"), button_label="Open Resolver",
    )
