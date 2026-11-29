from django.db import migrations


def forward(apps, schema_editor):
    SystemFeedback = apps.get_model("system_feedback", "SystemFeedback")
    SystemFeedback.objects.filter(category="other").update(category="question")
    SystemFeedback.objects.filter(reviewed=True).update(status="closed")


def backward(apps, schema_editor):
    SystemFeedback = apps.get_model("system_feedback", "SystemFeedback")
    SystemFeedback.objects.filter(category="question").update(category="other")
    SystemFeedback.objects.exclude(status="new").update(reviewed=True)


class Migration(migrations.Migration):

    dependencies = [("system_feedback", "0002_status_reply_screenshot")]

    operations = [migrations.RunPython(forward, backward)]
