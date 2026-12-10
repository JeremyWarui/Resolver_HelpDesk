"""Neither create nor update takes a name: the email is the identity."""

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from rest_framework import serializers

from apps.accounts.identity import display_name, identity_from_email
from apps.accounts.models import CAMPUS_ROLES, ROLE_CHOICES
from apps.accounts.posts import PostRefused, assign_role, ensure_requester
from apps.org.models import Campus, Trade
from apps.org.serializers import CampusSerializer

User = get_user_model()


class CampusRosterSerializer(CampusSerializer):
    """A campus and who staffs it.

    Staffing lives here, not in `org`: a post is a `RoleAssignment`, and `org`
    reading one would close an org → accounts → org cycle.
    """

    hos_name = serializers.SerializerMethodField()
    technician_count = serializers.IntegerField(read_only=True)

    class Meta(CampusSerializer.Meta):
        fields = CampusSerializer.Meta.fields + ["hos_name", "technician_count"]

    def get_hos_name(self, campus):
        """None when the post is vacant."""
        posts = campus.hos_posts
        return display_name(posts[0].user) if posts else None


class UserMinSerializer(serializers.Serializer):
    """How a person appears inside somebody else's payload.

    `full_name` is `identity.display_name` — never assembled at the call site,
    and never blank.
    """

    id = serializers.IntegerField(read_only=True)
    full_name = serializers.SerializerMethodField()

    def get_full_name(self, obj):
        return display_name(obj)


class RoleAssignmentWriteSerializer(serializers.Serializer):
    """Replaces a user's role. It does not merge with what they held.

    Which roles carry a campus is `CAMPUS_ROLES`, the list `RoleAssignment.clean()`
    enforces on save.
    """

    role = serializers.ChoiceField(choices=ROLE_CHOICES)
    campus_id = serializers.IntegerField(required=False, allow_null=True)
    trade_ids = serializers.ListField(
        child=serializers.IntegerField(), required=False, default=list
    )

    def validate(self, attrs):
        role = attrs["role"]
        attrs["scope"] = {}
        if role in CAMPUS_ROLES:
            campus_id = attrs.get("campus_id")
            if not campus_id:
                raise serializers.ValidationError({"campus_id": f"A {role} assignment requires a campus."})
            campus = Campus.objects.filter(pk=campus_id).first()
            if campus is None:
                raise serializers.ValidationError({"campus_id": "Campus not found."})
            attrs["scope"] = {"campus": campus}

        attrs["trades"] = self._validate_trades(role, attrs.get("trade_ids") or [])
        return attrs

    def _validate_trades(self, role, trade_ids):
        if role != "technician":
            if trade_ids:
                raise serializers.ValidationError(
                    {"trade_ids": "Only technician assignments carry trades."}
                )
            return []

        if not trade_ids:
            raise serializers.ValidationError(
                {
                    "trade_ids": "A technician assignment requires at least one "
                    "trade, or they would see no tickets."
                }
            )
        found = list(Trade.objects.filter(pk__in=trade_ids))
        if len(found) != len(set(trade_ids)):
            raise serializers.ValidationError(
                {"trade_ids": "Every id must name a real trade."}
            )
        return found

    def save(self, target):
        """Returns `(role_assignment, displaced_user)`."""
        try:
            return assign_role(
                target,
                self.validated_data["role"],
                trades=self.validated_data["trades"],
                **self.validated_data["scope"],
            )
        except PostRefused as exc:
            raise serializers.ValidationError({"role": str(exc)}) from exc


# What can be wrong with an account that can still sign in, as code: (what is
# wrong, what it does to them). The Users page lists these.
PROBLEMS = {
    "no_home_campus": ("No home campus", "A ticket they raise has no campus to route to."),
    "technician_without_trade": ("Technician with no trade", "They match no tickets, so their queue stays empty."),
}


class UserAdminSerializer(UserMinSerializer, serializers.ModelSerializer):
    """An account as the admin's register lists it. `home_campus_*` is where the person is based, which
    routes the tickets they raise.

    `trade_ids` and `trade_names` read `technician_trades`: prefetch it with `__trade`.
    """

    role = serializers.SerializerMethodField()
    home_campus_id = serializers.IntegerField(source="campus_id", read_only=True)
    home_campus_name = serializers.CharField(source="campus.name", read_only=True)
    problems = serializers.SerializerMethodField()
    trade_ids = serializers.SerializerMethodField()
    trade_names = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "full_name",
            "email",
            "last_login",
            "is_active",
            "role",
            "home_campus_id",
            "home_campus_name",
            "problems",
            "trade_ids",
            "trade_names",
        ]
        read_only_fields = fields

    def get_role(self, obj):
        return obj.role or "user"

    def get_problems(self, obj):
        """What keeps this account from working, in PROBLEMS order; empty when nothing does."""
        found = {
            "no_home_campus": obj.campus_id is None,
            "technician_without_trade": obj.role == "technician" and not obj.technician_trades.all(),
        }
        return [{"code": c, "label": label, "effect": effect} for c, (label, effect) in PROBLEMS.items() if found[c]]

    def get_trade_ids(self, obj):
        return [trade.pk for trade in _trades(obj)]

    def get_trade_names(self, obj):
        return [trade.name for trade in _trades(obj)]


def _trades(user):
    """The trades a technician works, once each, by name."""
    return sorted({link.trade for link in user.technician_trades.all()}, key=lambda trade: trade.name)


def _campus_must_exist(value):
    """None passes — an update uses it to clear the user's campus."""
    if value is not None and not Campus.objects.filter(pk=value).exists():
        raise serializers.ValidationError("Campus not found.")
    return value


def _email_must_be_free(value, instance=None):
    """Case-insensitive: two accounts differing only in case would be two ways
    to sign in as different people. `instance` is the account being updated,
    which does not collide with itself."""
    qs = User.objects.filter(email__iexact=value)
    if instance is not None:
        qs = qs.exclude(pk=instance.pk)
    if qs.exists():
        raise serializers.ValidationError("A user with this email already exists.")
    return value


def _email_must_carry_a_name(value):
    """`john@` is fine, `@ksg.ac.ke` is not — an account with no name to show
    renders as its username everywhere, forever, and the email cannot be edited
    into a name without renaming the login."""
    _, first, _ = identity_from_email(value)
    if not first:
        raise serializers.ValidationError(
            "The email must have a name before the '@' — e.g. john.doe@ksg.ac.ke"
        )
    return value


class UserCreateSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)
    campus_id = serializers.IntegerField()

    def validate_email(self, value):
        return _email_must_carry_a_name(_email_must_be_free(value))

    def validate_campus_id(self, value):
        return _campus_must_exist(value)

    def create(self, validated_data):
        email = validated_data["email"]
        # Two creates at once can derive the same username; the second tries again.
        for _ in range(3):
            username, first_name, last_name = identity_from_email(email)
            try:
                with transaction.atomic():
                    user = User.objects.create_user(
                        username=username,
                        email=email,
                        password=validated_data["password"],
                        first_name=first_name,
                        last_name=last_name,
                        campus_id=validated_data["campus_id"],
                    )
                    ensure_requester(user)
                return user
            except IntegrityError:
                if User.objects.filter(email__iexact=email).exists():
                    raise serializers.ValidationError(
                        {"email": ["A user with this email already exists."]}
                    ) from None
        raise serializers.ValidationError({"email": ["The account could not be created. Try again."]})


class UserUpdateSerializer(serializers.Serializer):
    """Name and username are not editable — changing the email re-derives them,
    and there is no way to set one on its own."""

    email = serializers.EmailField(required=False)
    campus_id = serializers.IntegerField(required=False, allow_null=True)

    def validate_email(self, value):
        return _email_must_carry_a_name(_email_must_be_free(value, self.instance))

    def validate_campus_id(self, value):
        return _campus_must_exist(value)

    def update(self, instance, validated_data):
        fields = []
        email = validated_data.get("email")
        if email and email.lower() != (instance.email or "").lower():
            instance.email = email
            (
                instance.username,
                instance.first_name,
                instance.last_name,
            ) = identity_from_email(email, exclude_pk=instance.pk)
            fields += ["email", "username", "first_name", "last_name"]
        if "campus_id" in validated_data:
            instance.campus_id = validated_data["campus_id"]
            fields.append("campus")
        if fields:
            try:
                with transaction.atomic():
                    instance.save(update_fields=fields)
            except IntegrityError:
                raise serializers.ValidationError(
                    {"email": ["A user with this email already exists."]}
                ) from None
        return instance
