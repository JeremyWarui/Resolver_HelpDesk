"""Read and write shapes for the facility registry."""

from rest_framework import serializers

from apps.facilities.models import Facility, FacilityType


class FacilityTypeSerializer(serializers.ModelSerializer):
    """A facility type: the code picks the location form, the name labels it."""

    class Meta:
        model = FacilityType
        fields = ["id", "name", "code"]


class FacilitySerializer(serializers.ModelSerializer):
    """A registered place, with its type's code and name."""

    campus_name = serializers.CharField(source="campus.name", read_only=True)
    facility_type_code = serializers.CharField(
        source="facility_type.code", read_only=True
    )
    facility_type_name = serializers.CharField(
        source="facility_type.name", read_only=True
    )
    # Annotated by the view: when the caller last raised a job here.
    last_used_at = serializers.DateTimeField(read_only=True, default=None)

    class Meta:
        model = Facility
        fields = [
            "id",
            "name",
            "campus",
            "campus_name",
            "facility_type",
            "facility_type_code",
            "facility_type_name",
            "detail",
            "last_used_at",
        ]
