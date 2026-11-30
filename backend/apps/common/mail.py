"""Every email Resolver sends: built from `templates/email/`, sent off the request thread.

Each email is a pair of templates, `<name>.txt` and `<name>.html`, the HTML
extending `base.html`. Building and sending both happen on another thread and
are logged, never raised, so a broken template or mail server fails nobody's
request.
"""

import logging
import threading
from smtplib import SMTPRecipientsRefused, SMTPResponseException, SMTPSenderRefused

from django.conf import settings
from django.core.mail import EmailMultiAlternatives, get_connection
from django.db import connections
from django.template.loader import render_to_string

logger = logging.getLogger(__name__)

def _permanent(error) -> bool:
    """A failure sending this message again cannot fix: a header with a newline, a 5xx about the message itself."""
    if isinstance(error, ValueError):
        return True
    if isinstance(error, SMTPRecipientsRefused):
        return all(code >= 500 for code, _ in error.recipients.values())
    return isinstance(error, SMTPResponseException) and error.smtp_code >= 500 and not _refuses_sender(error)


def _refuses_sender(error) -> bool:
    """The server refuses this sender or account, not one message: a wrong From, or the daily limit reached."""
    if isinstance(error, SMTPSenderRefused):
        return True
    text = getattr(error, "smtp_error", b"")
    text = text.decode(errors="replace") if isinstance(text, bytes) else str(text)
    return "5.4.5" in text or "limit" in text.lower()


def app_url(path: str = "/") -> str:
    """An address in the web app, for a link in an email."""
    return f"{settings.FRONTEND_URL.rstrip('/')}{path}"


def compose(template: str, to: str, subject: str, **context) -> EmailMultiAlternatives:
    """One email to `to`: plain text from `email/<template>.txt`, with the HTML from `email/<template>.html`."""
    context["subject"] = subject
    message = EmailMultiAlternatives(subject, render_to_string(f"email/{template}.txt", context), to=[to])
    message.attach_alternative(render_to_string(f"email/{template}.html", context), "text/html")
    return message


def send_later(build, what: str) -> None:
    """On another thread, send the emails `build()` returns. `what` names them in the log; nothing is raised."""
    try:
        in_background(_build_and_send, build, what)
    except Exception:
        logger.exception("Starting to send %s failed", what)


def in_background(fn, *args, daemon=False) -> None:
    """Run `fn` on its own thread. Not a daemon unless asked: a management command waits for its mail before it exits."""
    threading.Thread(target=_closing, args=(fn, *args), daemon=daemon).start()


def _closing(fn, *args):
    # A thread opens its own database connections; nothing else closes them.
    try:
        fn(*args)
    except Exception:
        logger.exception("Background email work failed")
    finally:
        connections.close_all()


def _build_and_send(build, what):
    try:
        messages = build()
    except Exception:
        logger.exception("Building %s failed", what)
        return
    deliver(messages, what)


def deliver(messages, what: str) -> list:
    """Send each message and return those worth trying again.

    A message the server refuses, or that cannot be sent at all, is logged and
    dropped. A dropped connection is reopened for the next message; a server
    that cannot be reached, or refuses the sender, leaves the rest for later.
    """
    retry = []
    connection = None
    for i, message in enumerate(messages):
        if connection is None:
            try:
                connection = get_connection()
                connection.open()
            except Exception:
                logger.exception("Connecting to send %d %s failed", len(messages) - i, what)
                return retry + list(messages[i:])
        try:
            connection.send_messages([message])
        except Exception as error:
            if _refuses_sender(error):
                logger.exception("The mail server refuses to send %s now; %d left for later", what, len(messages) - i)
                _close(connection)
                return retry + list(messages[i:])
            if _permanent(error):
                logger.exception("One of %s to %s can never be sent", what, message.to)
                continue
            logger.exception("Sending one of %s to %s failed", what, message.to)
            retry.append(message)
            connection = _close(connection)
    _close(connection)
    if messages:
        logger.info("Sent %d of %d %s", len(messages) - len(retry), len(messages), what)
    return retry


def _close(connection):
    try:
        if connection is not None:
            connection.close()
    except Exception:
        logger.exception("Closing the mail connection failed")
    return None
