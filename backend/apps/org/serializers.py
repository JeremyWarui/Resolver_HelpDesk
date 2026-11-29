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
    """An issue as a requester picks it. Flat: `trade` is the id, since the tree nests these under it already."""

    class Meta:
        model = ServiceItem
        fields = ["id", "trade", "name", "is_active", "hint"]


class ServiceItemSerializer(serializers.ModelSerializer):
    """An issue as the admin sets it up: its default priority, and how many jobs have used it.

    The counts come from `with_job_counts`; a queryset without it reads 0.
    """

    jobs_this_year = serializers.IntegerField(read_only=True, default=0)
    jobs_total = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = ServiceItem
        fields = ["id", "trade", "name", "is_active", "hint", "default_priority", "jobs_this_year", "jobs_total"]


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
