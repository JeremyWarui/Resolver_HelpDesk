"""Passwords set by an emailed link, and the emails about them.

The link carries Django's reset token, which is built from the password hash,
so it works once: it stops when the password changes, and after
`PASSWORD_RESET_TIMEOUT` whatever happens. A deactivated account cannot use it.
The same link welcomes a new account, and a changed password is reported to
its owner.
"""

import logging

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator as tokens
from django.db import transaction
from django.utils import timezone
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken

from apps.accounts.identity import display_name
from apps.analytics.metrics import REPORT_TZ
from apps.common import mail

logger = logging.getLogger(__name__)
User = get_user_model()

class ResetRefused(ValueError):
    """The link is wrong, used or expired."""


def normalise(email):
    """The one form an address is matched and rate-limited by; empty for anything not plain ASCII text."""
    if not isinstance(email, str):
        return ""
    email = email.strip().lower()
    return email if email.isascii() else ""


def send_reset_link(email):
    """Email a reset link to every active account using `email`. Says nothing about whether one exists.

    The accounts are found here; the messages are built and sent on another
    thread, so the request takes as long for an unknown address as for a known
    one, and a slow mail server or a broken template fails nobody's request.
    """
    email = normalise(email)
    if not email:
        return
    users = [u for u in User.objects.filter(email__iexact=email, is_active=True) if u.has_usable_password()]
    if users:
        mail.send_later(lambda: [
            mail.compose(
                "password_reset", user.email, "Reset your Resolver password",
                name=_first_name(user), email=user.email, minutes=_minutes(), button_url=reset_link(user),
                button_label="Choose a new password",
            )
            for user in users
        ], "password reset link(s)")


def send_welcome(user):
    """Email a new account the link that sets its first password, once the account is saved."""
    def build():
        return [mail.compose(
            "welcome", user.email, "Your Resolver account is ready",
            name=_first_name(user), email=user.email, minutes=_minutes(),
            campus=getattr(user.campus, "name", "your campus"),
            button_url=reset_link(user), button_label="Choose your password",
            setup_url=mail.app_url("/forgot-password?first=1"),
        )]
    transaction.on_commit(lambda: mail.send_later(build, "welcome email"))


def _first_name(user):
    return user.first_name or display_name(user)


def _minutes():
    return settings.PASSWORD_RESET_TIMEOUT // 60


def reset_link(user):
    """The frontend page that takes the new password, with this user's id and token."""
    uid = urlsafe_base64_encode(force_bytes(user.pk))
    return mail.app_url(f"/reset-password?uid={uid}&token={tokens.make_token(user)}")


def reset_password(uid, token, password):
    """Set a new password from a link, and sign the account out everywhere.

    Raises `ResetRefused` for a bad, used or expired link, and Django's
    `ValidationError` for a password the validators reject.
    """
    if not all(isinstance(v, str) for v in (uid, token, password)):
        raise ResetRefused
    try:
        pk = int(force_str(urlsafe_base64_decode(uid)))
    except (TypeError, ValueError, OverflowError):
        raise ResetRefused from None

    # The lock makes a second use of the same link wait, then see the new
    # password hash, which the token no longer matches.
    with transaction.atomic():
        user = User.objects.select_for_update().filter(pk=pk, is_active=True).first()
        if user is None or not tokens.check_token(user, token):
            raise ResetRefused

        validate_password(password, user)
        set_password_everywhere(user, password)
    logger.info("Password reset for user %s", user.pk)
    return user


def set_password_everywhere(user, password):
    """Set `password`, end every session the account has, and tell its owner by email.

    Access tokens die with the old password hash (CHECK_REVOKE_TOKEN); refresh
    tokens are blacklisted, so no session outlives the change.
    """
    user.set_password(password)
    user.save(update_fields=["password"])
    for outstanding in OutstandingToken.objects.filter(user=user):
        BlacklistedToken.objects.get_or_create(token=outstanding)
    when = timezone.localtime(timezone.now(), REPORT_TZ).strftime("%d %B %Y at %H:%M")
    transaction.on_commit(lambda: mail.send_later(lambda: [mail.compose(
        "password_changed", user.email, "Your Resolver password was changed",
        name=_first_name(user), email=user.email, when=f"{when}, Kenyan time",
        button_url=mail.app_url("/forgot-password"), button_label="Reset your password",
    )], "password changed notice"))
