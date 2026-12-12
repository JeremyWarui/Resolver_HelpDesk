"""
Auth and user-management endpoints, and the token claims they issue.

The role claim is re-read from the database at issue time, never copied from
the token being replaced, so a role change lands on the next silent refresh.
"""

import logging

from django.conf import settings
from django.contrib.auth import authenticate, get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.cache import cache
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import Count, Prefetch, Q
from django.shortcuts import get_object_or_404
from rest_framework import generics, status
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.identity import display_name
from apps.accounts.models import RoleAssignment, TechnicianTrade
from apps.accounts.password_reset import ResetRefused, normalise, reset_password, send_reset_link, send_welcome, set_password_everywhere
from apps.accounts.scope import visible_campuses
from apps.accounts.serializers import (
    CampusRosterSerializer,
    RoleAssignmentWriteSerializer,
    UserAdminSerializer,
    UserCreateSerializer,
    UserUpdateSerializer,
)
from apps.common.params import is_an_id
from apps.common.roles import IsAdminGroup, IsAdminOrManagerReadOnly, resolve_role
from apps.org.models import Campus
from apps.tickets.models import ACTIVE_STATUSES
from apps.tickets.phone import InvalidPhoneNumber, normalise_phone
from apps.tickets.scope import listed_ticket_qs

_logger = logging.getLogger(__name__)
User = get_user_model()

REFRESH_COOKIE = "resolver_refresh"


def build_tokens(user):
    """Return a (refresh, access) pair carrying the role claim `resolve_role` trusts."""
    refresh = RefreshToken.for_user(user)
    refresh["role"] = user.role
    return refresh, refresh.access_token


def serialize_auth_user(user):
    """The signed-in user in the shape `/users/` renders, plus the first name the dashboard greets and their phone."""
    data = UserAdminSerializer(user).data
    data["first_name"] = user.first_name
    data["phone"] = user.phone
    return data


def _set_refresh_cookie(response, refresh_token):
    response.set_cookie(
        key=REFRESH_COOKIE,
        value=str(refresh_token),
        max_age=int(api_settings.REFRESH_TOKEN_LIFETIME.total_seconds()),
        httponly=True,
        samesite="Lax",
        # Off only for local http development. This carries a seven-day session.
        secure=not settings.DEBUG,
    )


def _session_response(user):
    """What a successful sign-in returns: the user, an access token, the refresh cookie."""
    refresh, access = build_tokens(user)
    response = Response(
        {
            "user": serialize_auth_user(user),
            "accessToken": str(access),
        },
        status=status.HTTP_200_OK,
    )
    _set_refresh_cookie(response, refresh)
    return response


def _get_user(pk):
    return get_object_or_404(User, pk=pk)


# What a refused sign-in says. A turned-off account is named only to someone who knows its password.
WRONG_LOGIN = "That email and password do not match an account."
TURNED_OFF = "This account is turned off. Ask the administrator to turn it back on."
LOCKED_OUT = "Too many wrong passwords for this email. Wait 15 minutes, or use Forgot password."
# Wrong passwords allowed per address in LOGIN_WINDOW seconds; a sign-in that succeeds clears the count.
LOGIN_TRIES = 10
LOGIN_WINDOW = 15 * 60


def _failures_key(email):
    return f"login-failures:{normalise(email)}"


def _authenticate_by_email(email, password):
    """Sign in on the email address, since Django authenticates on the username.

    Returns (user, None) or (None, the reason it was refused). Every path hashes the
    password once, so the time taken says nothing about whether the address exists.
    """
    account = User.objects.filter(email__iexact=email).first()
    if account is None:
        User().set_password(password)
        return None, WRONG_LOGIN
    if not account.is_active:
        return None, TURNED_OFF if account.check_password(password) else WRONG_LOGIN
    user = authenticate(username=account.username, password=password)
    return (user, None) if user is not None else (None, WRONG_LOGIN)


@api_view(["POST"])
@permission_classes([AllowAny])
def jwt_login(request):
    """POST /auth/login/ — {email, password} to an access token and refresh cookie.

    After LOGIN_TRIES wrong passwords for one address it refuses that address for LOGIN_WINDOW.
    """
    email = (_field(request, "email") or "").strip()
    password = _field(request, "password") or ""

    if not email or not password:
        return Response(
            {"email": ["Email and password are required."]},
            status=status.HTTP_400_BAD_REQUEST,
        )

    key = _failures_key(email)
    if cache.get(key, 0) >= LOGIN_TRIES:
        return Response({"detail": LOCKED_OUT}, status=status.HTTP_429_TOO_MANY_REQUESTS)
    user, refused = _authenticate_by_email(email, password)
    if not user:
        cache.set(key, cache.get(key, 0) + 1, LOGIN_WINDOW)
        return Response({"detail": refused}, status=status.HTTP_401_UNAUTHORIZED)

    cache.delete(key)
    return _session_response(user)


@api_view(["POST"])
@permission_classes([AllowAny])
def jwt_refresh(request):
    """POST /auth/refresh/ — a new token pair built from the current assignment."""
    raw_refresh = request.COOKIES.get(REFRESH_COOKIE)
    if not raw_refresh:
        return Response(
            {"detail": "No refresh token."}, status=status.HTTP_401_UNAUTHORIZED
        )

    # Only the token work is guarded. Answering a failure further down with 401
    # would send the caller to the login screen for a fault signing in cannot fix.
    try:
        refresh = RefreshToken(raw_refresh)
        refresh.verify()
        refresh.blacklist()
        user = User.objects.get(pk=refresh[api_settings.USER_ID_CLAIM], is_active=True)
    except Exception as exc:
        _logger.debug("jwt_refresh rejected a token: %s", exc)
        return Response(
            {"detail": "Invalid or expired refresh token."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    new_refresh, new_access = build_tokens(user)

    # The role the database holds now; the client signs out when it differs from its cached user's.
    response = Response(
        {
            "accessToken": str(new_access),
            "role": user.role,
        },
        status=status.HTTP_200_OK,
    )
    _set_refresh_cookie(response, new_refresh)
    return response


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def jwt_logout(request):
    """POST /auth/logout/ — blacklist the refresh token and clear the cookie."""
    raw_refresh = request.COOKIES.get(REFRESH_COOKIE)
    if raw_refresh:
        try:
            RefreshToken(raw_refresh).blacklist()
        except Exception:
            # An expired or already-blacklisted token is still a signed-out user.
            pass
    response = Response(status=status.HTTP_204_NO_CONTENT)
    response.delete_cookie(REFRESH_COOKIE)
    return response


class MeView(APIView):
    """GET /auth/me/ — the signed-in user and their current role. PATCH sets their phone, the one thing they change."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        # Re-read, not from the token's claims: a role change lands on this call.
        return Response(serialize_auth_user(request.user))

    def patch(self, request):
        if set(request.data) - {"phone"}:
            return Response(
                {"detail": "Only your phone can be changed here. Your name, email and campus are set by the administrator."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            request.user.phone = normalise_phone(request.data.get("phone", ""))
        except InvalidPhoneNumber as error:
            return Response({"phone": [str(error)]}, status=status.HTTP_400_BAD_REQUEST)
        request.user.save(update_fields=["phone"])
        return Response(serialize_auth_user(request.user))


class PasswordChangeThrottle(SimpleRateThrottle):
    """Guesses at the current password, per account."""

    scope = "password_change"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": request.user.pk}


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([PasswordChangeThrottle])
def password_change(request):
    """POST /auth/password/ — a new password, given the current one.

    Every session ends, this one included, so the answer is a new session for this device.
    """
    user = request.user
    if not user.check_password(request.data.get("current_password", "")):
        return Response({"current_password": ["That is not your current password."]}, status=status.HTTP_400_BAD_REQUEST)
    new = request.data.get("new_password", "")
    try:
        validate_password(new, user)
    except DjangoValidationError as error:
        return Response({"new_password": list(error.messages)}, status=status.HTTP_400_BAD_REQUEST)
    set_password_everywhere(user, new)
    _logger.info("Password changed by user %s", user.pk)
    return _session_response(user)


class CampusRosterView(generics.ListAPIView):
    """GET /campus-roster/: every campus with its head and technician count, for the admin and the manager."""

    serializer_class = CampusRosterSerializer
    permission_classes = [IsAdminOrManagerReadOnly]

    def get_queryset(self):
        return (
            Campus.objects.prefetch_related(
                # One query per page, not per row. At most one row comes back:
                # `accounts.posts` displaces the incumbent when the post is filled.
                Prefetch(
                    "role_assignments",
                    # A deactivated head holds nothing: the post reads as vacant.
                    queryset=RoleAssignment.objects.filter(
                        role="hos", user__is_active=True
                    ).select_related("user"),
                    to_attr="hos_posts",
                )
            )
            # People, not links: a technician working two trades here has two rows.
            .annotate(
                technician_count=Count(
                    "technician_trades__user",
                    filter=Q(technician_trades__user__is_active=True),
                    distinct=True,
                )
            ).order_by("name")
        )


class UserRoleAssignmentView(APIView):
    """POST /users/{pk}/role-assignments/: replace the one role. Answers `{displaced}` when it took a post off
    someone, otherwise 204."""

    permission_classes = [IsAdminGroup]

    def post(self, request, pk):
        target = _get_user(pk)
        serializer = RoleAssignmentWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        _, displaced = serializer.save(target)

        if displaced is None:
            return Response(status=status.HTTP_204_NO_CONTENT)
        name = display_name(displaced)
        return Response({"displaced": {
            "id": displaced.id,
            "full_name": name,
            "email": displaced.email,
            "detail": (
                f"{name} held this post and is now a requester. Assign them a "
                "new role if they are moving rather than leaving."
            ),
        }})


class UserListCreateView(generics.ListCreateAPIView):
    """GET and POST /users/ — the admin user list, and account creation."""

    permission_classes = [IsAdminGroup]
    queryset = (
        User.objects.select_related("campus", "role_assignment__campus")
        .prefetch_related("technician_trades__trade")
        .order_by("-date_joined")
    )

    def get_serializer_class(self):
        if self.request.method == "POST":
            return UserCreateSerializer
        return UserAdminSerializer

    def create(self, request, *args, **kwargs):
        """Create the account, email its owner the link to their first password, and answer in the read shape."""
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        send_welcome(user)
        return Response(UserAdminSerializer(user).data, status=status.HTTP_201_CREATED)


class UserDetailView(APIView):
    """PATCH /users/{pk}/. An account is never deleted: see UserActiveView."""

    permission_classes = [IsAdminGroup]

    def patch(self, request, pk):
        serializer = UserUpdateSerializer(
            _get_user(pk), data=request.data, partial=True
        )
        serializer.is_valid(raise_exception=True)
        return Response(UserAdminSerializer(serializer.save()).data)


class UserActiveView(APIView):
    """POST /users/{pk}/deactivate/ and /users/{pk}/reactivate/.

    A deactivated person cannot sign in, holds no post and drops off every
    picker; their tickets, comments and history stay as they were. The admin
    cannot deactivate themselves.
    """

    permission_classes = [IsAdminGroup]
    active = True

    def post(self, request, pk):
        user = _get_user(pk)
        if not self.active and user == request.user:
            return Response(
                {"detail": "You cannot deactivate your own account."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        user.is_active = self.active
        user.save(update_fields=["is_active"])
        return Response(UserAdminSerializer(user).data)


class ScopedTechnicianRosterView(APIView):
    """GET /technicians/ — the technicians in the caller's scope, their trades, and the live jobs each holds.

    Includes idle ones, unlike any list derived from tickets. `active` counts
    the live jobs the caller's ticket table lists, however long ago raised. Scope comes from
    the JWT role and fails closed; `?campus=` and `?trade=` narrow what it
    returned. The assignment modal must send the trade, or an HOS can give a
    Plumbing job to a carpenter, who then gets a 403 on their own ticket.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        role = resolve_role(request)
        links = TechnicianTrade.objects.filter(
            campus__in=visible_campuses(request.user, role), user__is_active=True
        )
        for param, column in (("campus", "campus_id"), ("trade", "trade_id")):
            if raw := request.query_params.get(param):
                links = links.filter(**{column: int(raw)}) if is_an_id(raw) else links.none()

        # Each row's trades and campuses are the links in scope, not every link the person holds.
        users = list(
            User.objects.filter(pk__in=links.values("user_id"))
            .select_related("campus", "role_assignment__campus")
            .prefetch_related(Prefetch("technician_trades", queryset=links.select_related("trade")))
        )
        held = (
            listed_ticket_qs(request.user, role)
            .filter(status__in=ACTIVE_STATUSES, assigned_to__in=users)
            .order_by()
            .values("assigned_to")
            .annotate(n=Count("id"))
        )
        active = {r["assigned_to"]: r["n"] for r in held}
        rows = []
        for user, row in zip(users, UserAdminSerializer(users, many=True).data):
            # Every campus they hold a pair at, which can be more than their role's one.
            row["campus_ids"] = sorted({link.campus_id for link in user.technician_trades.all()})
            row["active"] = active.get(user.pk, 0)
            row["primary_campus_name"] = user.role_campus.name if user.role_campus else None
            rows.append(row)

        return Response(sorted(rows, key=lambda row: row["full_name"].lower()))


def _field(request, key):
    """A text field from the body, or None when the body is not an object or the value is not text."""
    data = request.data if isinstance(request.data, dict) else {}
    value = data.get(key)
    return value if isinstance(value, str) else None


class _ResetByEmailThrottle(SimpleRateThrottle):
    """Counts reset requests per address, in the form `send_reset_link` matches it by."""

    scope = "password_reset_email"

    def get_cache_key(self, request, view):
        email = normalise(_field(request, "email"))
        return self.cache_format % {"scope": self.scope, "ident": email} if email else None


class _ResetByIpThrottle(SimpleRateThrottle):
    scope = "password_reset_ip"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


class _ResetConfirmThrottle(_ResetByIpThrottle):
    scope = "password_reset_confirm"


RESET_SENT = "If an account uses that address, a link to reset its password is on its way."


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([_ResetByIpThrottle, _ResetByEmailThrottle])
def password_reset_request(request):
    """POST /auth/password-reset/ — {email}. The same answer whether or not the account exists."""
    email = (_field(request, "email") or "").strip()
    if not email:
        return Response({"email": ["Enter your email address."]}, status=status.HTTP_400_BAD_REQUEST)
    send_reset_link(email)
    return Response({"detail": RESET_SENT})


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([_ResetConfirmThrottle])
def password_reset_confirm(request):
    """POST /auth/password-reset/confirm/ — {uid, token, password} sets the new password."""
    try:
        reset_password(_field(request, "uid"), _field(request, "token"), _field(request, "password") or "")
    except ResetRefused:
        return Response(
            {"token": ["This link has expired or has already been used. Ask for a new one."]},
            status=status.HTTP_400_BAD_REQUEST,
        )
    except DjangoValidationError as exc:
        return Response({"password": list(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)
    return Response({"detail": "Your password has been changed. Sign in with the new one."})
