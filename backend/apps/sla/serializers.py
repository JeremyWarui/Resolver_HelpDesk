"""Read and write shape for priorities."""

from rest_framework import serializers

from apps.sla.models import Priority

# Both are ordered pairs, and each names the field that must not exceed the
# other. Response comes before resolution; the HOS threshold before the HOD's.
ORDERED_PAIRS = (
    ("response_minutes", "resolution_minutes"),
    ("escalate_to_hos_minutes", "escalate_to_hod_minutes"),
)


class PrioritySerializer(serializers.ModelSerializer):
    class Meta:
        model = Priority
        fields = [
            "id",
            "name",
            "rank",
            "response_minutes",
            "resolution_minutes",
            "escalate_to_hos_minutes",
            "escalate_to_hod_minutes",
        ]

    def validate(self, attrs):
        """Keep response <= resolution and the HOS threshold <= the HOD's, judged on the row the write would produce."""
        for earlier, later in ORDERED_PAIRS:
            first = attrs.get(earlier, getattr(self.instance, earlier))
            second = attrs.get(later, getattr(self.instance, later))
            if first > second:
                raise serializers.ValidationError(
                    {later: f"Must be at least {earlier} ({first})."}
                )
        return attrs
