"""Management command: process automatic ticket escalations.

Delegates to apps.tickets.escalation. The server's task runs it every
ESCALATION_INTERVAL_MINUTES with --scheduled (on Windows,
scripts/windows/register-escalation-task.ps1 sets that up); only those runs
tell the SLA Rules page the schedule is alive, and those runs also email any
notification a failed send or a restart left unsent:
    python manage.py process_auto_escalations --scheduled   # what the task runs
    python manage.py process_auto_escalations               # a run by hand

What a run would move is previewed on the SLA Rules page (/escalations/preview/).
"""

import logging

from django.core.management.base import BaseCommand

from apps.notifications import mailing
from apps.tickets.escalation import record_run

logger = logging.getLogger(__name__)


class Command(BaseCommand):
    help = "Process automatic ticket escalations per the priority's thresholds."

    def add_arguments(self, parser):
        parser.add_argument(
            "--scheduled",
            action="store_true",
            help="Record the run as the server's scheduled task. Only the task passes this.",
        )

    def handle(self, *args, **options):
        try:
            run = record_run(scheduled=options["scheduled"])
        finally:
            if options["scheduled"]:
                try:
                    mailing.send_unsent()
                except Exception:
                    logger.exception("Sending unsent email failed")
        self.stdout.write(
            self.style.SUCCESS(
                f"Escalated {run.to_hos + run.to_hod} ticket(s): "
                f"{run.to_hos} to the HOS, {run.to_hod} to the HOD."
            )
        )
