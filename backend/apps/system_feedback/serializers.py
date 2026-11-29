"""System feedback as sent, as the admin reads it, and the admin's answer."""

from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.files.base import ContentFile
from rest_framework import serializers

from apps.accounts.identity import display_name
from apps.system_feedback.models import SystemFeedback
from apps.system_feedback.screenshots import signed_url
from apps.tickets.attachments import IMAGE_MIME_TYPES, MIME_TO_EXT, process_upload

MESSAGE_MIN = 5


class SystemFeedbackSerializer(serializers.ModelSerializer):
    """Who sent it is taken from the request, never from the body. A screenshot is an image, shrunk as a ticket photo is."""

    author_name = serializers.SerializerMethodField()
    author_campus = serializers.SerializerMethodField()
    screenshot = serializers.FileField(write_only=True, required=False)
    screenshot_url = serializers.SerializerMethodField()

    class Meta:
        model = SystemFeedback
        fields = [
            "id",
            "category",
            "message",
            "page",
            "device",
            "screenshot",
            "screenshot_url",
            "status",
            "reply",
            "replied_at",
            "created_at",
            "author_name",
            "author_role",
            "author_campus",
        ]
        read_only_fields = ["id", "status", "reply", "replied_at", "created_at", "author_role"]

    def validate_message(self, value):
        value = value.strip()
        if len(value) < MESSAGE_MIN:
            raise serializers.ValidationError(
                f"Say a little more: at least {MESSAGE_MIN} characters."
            )
        return value

    def validate_screenshot(self, upload):
        if (upload.content_type or "").split(";")[0].strip().lower() not in IMAGE_MIME_TYPES:
            raise serializers.ValidationError("A screenshot must be a JPEG or PNG image.")
        try:
            data, content_type = process_upload(upload, upload.content_type)
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.messages) from None
        return ContentFile(data, name=f"screenshot{MIME_TO_EXT[content_type]}"), content_type

    def create(self, validated_data):
        shot = validated_data.pop("screenshot", None)
        if shot:
            validated_data["screenshot"], validated_data["screenshot_type"] = shot
        return super().create(validated_data)

    def get_author_name(self, obj):
        return display_name(obj.author) or "Deleted account"

    def get_author_campus(self, obj):
        campus = obj.author.campus if obj.author else None
        return campus.name if campus else None

    def get_screenshot_url(self, obj):
        return signed_url(obj, self.context.get("request")) if obj.screenshot else None


class SystemFeedbackAnswerSerializer(serializers.Serializer):
    """The admin's answer: a reply, which the sender is told of, or closing it without one."""

    reply = serializers.CharField(required=False, max_length=SystemFeedback.MESSAGE_MAX, trim_whitespace=True)
    status = serializers.ChoiceField(choices=["closed"], required=False)

    def validate(self, attrs):
        if bool(attrs.get("reply")) == ("status" in attrs):
            raise serializers.ValidationError("Send a reply, or close it without one.")
        return attrs
