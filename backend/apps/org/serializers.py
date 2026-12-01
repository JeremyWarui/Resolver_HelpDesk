"""
Reference data, not scoped: `org.views` decides who may read or write it.
Nothing here queries, and nothing here names a person.
"""

from rest_framework import serializers

from apps.org.models import Campus, ServiceItem, Trade


class CampusSerializer(serializers.ModelSerializer):
    """The campus itself. Who staffs it is a post, and
    `accounts.CampusRosterSerializer` is what reports that."""

    class Meta:
        model = Campus
        fields = ["id", "name", "code", "location"]


class CatalogItemSerializer(serializers.ModelSerializer):
    """A problem as a requester picks it. Flat: `trade` is the id, since the tree nests these under it already.

    `item` is its item's name and `shown_in` the facility type codes it is offered at; an issue from before
    the catalogue has neither, and is offered everywhere.
    """

    item = serializers.CharField(source="item.name", default=None, read_only=True)
    shown_in = serializers.SerializerMethodField()

    class Meta:
        model = ServiceItem
        fields = ["id", "trade", "name", "is_active", "hint", "item", "shown_in", "urgent", "asks_description"]

    def get_shown_in(self, problem):
        return [t.code for t in problem.item.facility_types.all()] if problem.item else None


class ServiceItemSerializer(serializers.ModelSerializer):
    """An issue as the admin sets it up: its default priority, and how many jobs have used it.

    The counts come from `with_job_counts`; a queryset without it reads 0.
    """

    jobs_this_year = serializers.IntegerField(read_only=True, default=0)
    jobs_total = serializers.IntegerField(read_only=True, default=0)
    item = serializers.CharField(source="item.name", default=None, read_only=True)

    class Meta:
        model = ServiceItem
        fields = [
            "id", "trade", "name", "is_active", "hint", "default_priority", "jobs_this_year", "jobs_total",
            "item", "urgent", "asks_description",
        ]
        read_only_fields = ["asks_description"]


class CatalogTradeSerializer(serializers.ModelSerializer):
    """A kind of work and its active issues, for the request sheet."""

    items = CatalogItemSerializer(source="service_items", many=True, read_only=True)

    class Meta:
        model = Trade
        fields = ["id", "name", "code", "is_active", "items"]


class TradeSerializer(serializers.ModelSerializer):
    """A kind of work and every issue under it, for the admin's catalogue."""

    items = ServiceItemSerializer(source="service_items", many=True, read_only=True)

    class Meta:
        model = Trade
        fields = ["id", "name", "code", "is_active", "items"]
