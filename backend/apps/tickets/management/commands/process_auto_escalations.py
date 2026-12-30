"""Run the escalation check, as the server's task does every ESCALATION_INTERVAL_MINUTES.

    python manage.py process_auto_escalations --scheduled   # what the task runs
    python manage.py process_auto_escalations               # a run by hand

Only a --scheduled run tells the SLA Rules page the schedule is alive, and it also emails
any notification left unsent.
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
