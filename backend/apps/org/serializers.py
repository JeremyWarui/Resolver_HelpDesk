"""
Reference data, not scoped: `org.views` decides who may read or write it.
Nothing here names a person.
"""

from django.db import transaction
from rest_framework import serializers

from apps.facilities.models import FacilityType
from apps.org.models import Campus, Item, ServiceItem, Trade


class CampusSerializer(serializers.ModelSerializer):
    """The campus itself. Who staffs it is a post, and
    `accounts.CampusRosterSerializer` is what reports that."""

    class Meta:
        model = Campus
        fields = ["id", "name", "code", "location"]


class CatalogItemSerializer(serializers.ModelSerializer):
    """A problem as a requester picks it, nested under its kind of work in the tree.

    `item` is its item's name and `shown_in` the facility type codes it is offered at; an issue from before
    the catalogue has neither, and is offered everywhere.
    """

    item = serializers.CharField(source="item.name", default=None, read_only=True)
    shown_in = serializers.SerializerMethodField()

    class Meta:
        model = ServiceItem
        fields = ["id", "name", "is_active", "item", "shown_in", "urgent", "asks_description"]

    def get_shown_in(self, problem):
        return [t.code for t in problem.item.facility_types.all()] if problem.item else None


class ServiceItemSerializer(serializers.ModelSerializer):
    """A problem as the admin sets it up: its item, default priority, and how many jobs have used it.

    `jobs_total` comes from `with_job_counts`; a queryset without it reads 0. `shown_in` is written to the
    problem's item in the same transaction as the problem, and read back on `/trades/`.
    """

    jobs_total = serializers.IntegerField(read_only=True, default=0)
    # The item it sits under, which the admin may move it to; its kind of work follows the item.
    item_id = serializers.PrimaryKeyRelatedField(source="item", queryset=Item.objects.all())
    shown_in = serializers.SlugRelatedField(
        slug_field="code", many=True, allow_empty=False, write_only=True, required=False,
        queryset=FacilityType.objects.all(),
    )

    class Meta:
        model = ServiceItem
        fields = [
            "id", "name", "is_active", "default_priority", "jobs_total",
            "item_id", "shown_in", "urgent", "asks_description",
        ]
        read_only_fields = ["asks_description"]

    @transaction.atomic
    def create(self, validated_data):
        shown = validated_data.pop("shown_in", None)
        problem = super().create(validated_data)
        if shown is not None:
            problem.item.facility_types.set(shown)
        return problem

    @transaction.atomic
    def update(self, instance, validated_data):
        shown = validated_data.pop("shown_in", None)
        if validated_data.get("is_active", instance.is_active) != instance.is_active:
            # The admin's own on or off, which a file listing the problem again leaves alone.
            validated_data["dropped"] = False
        problem = super().update(instance, validated_data)
        if shown is not None:
            problem.item.facility_types.set(shown)
        return problem

    def validate(self, attrs):
        if "name" in attrs:
            attrs["name"] = " ".join(attrs["name"].split())
        item = attrs.get("item", getattr(self.instance, "item", None))
        if item is None and "shown_in" in attrs:
            raise serializers.ValidationError({"shown_in": "Only a problem under an item is shown by place."})
        if item is not None:
            # Jobs keep the kind of work they were raised under, so a used problem stays in its own.
            if self.instance is not None and item.trade_id != self.instance.trade_id and self.instance.tickets.exists():
                raise serializers.ValidationError(
                    {"item_id": "Jobs have been raised on this problem, so it stays in its kind of work."}
                )
            attrs["trade"] = item.trade
            attrs["asks_description"] = item.name.lower().startswith("other")
            others = ServiceItem.objects.filter(item=item, name__iexact=attrs.get("name", getattr(self.instance, "name", "")))
            if self.instance is not None:
                others = others.exclude(pk=self.instance.pk)
            if others.exists():
                raise serializers.ValidationError({"name": f"{item.name} already has that problem."})
        return attrs


class CatalogueItemSerializer(serializers.ModelSerializer):
    """An item as the admin's catalogue reads it: its name and the facility type codes it is shown at."""

    shown_in = serializers.SlugRelatedField(source="facility_types", slug_field="code", many=True, read_only=True)

    class Meta:
        model = Item
        fields = ["id", "name", "shown_in"]


class CatalogTradeSerializer(serializers.ModelSerializer):
    """A kind of work and its active issues, for the request sheet."""

    items = CatalogItemSerializer(source="service_items", many=True, read_only=True)

    class Meta:
        model = Trade
        fields = ["id", "name", "code", "is_active", "items"]


class TradeSerializer(serializers.ModelSerializer):
    """A kind of work, its items and every problem under it, for the admin's catalogue."""

    items = ServiceItemSerializer(source="service_items", many=True, read_only=True)
    catalogue_items = CatalogueItemSerializer(many=True, read_only=True)

    class Meta:
        model = Trade
        fields = ["id", "name", "code", "is_active", "items", "catalogue_items"]
