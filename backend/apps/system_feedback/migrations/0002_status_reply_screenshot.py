import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("system_feedback", "0001_initial"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name="systemfeedback",
            name="status",
            field=models.CharField(choices=[("new", "New"), ("answered", "Answered"), ("closed", "Closed")], default="new", max_length=8),
        ),
        migrations.AddField(model_name="systemfeedback", name="reply", field=models.TextField(blank=True, max_length=2000)),
        migrations.AddField(
            model_name="systemfeedback",
            name="replied_by",
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(model_name="systemfeedback", name="replied_at", field=models.DateTimeField(blank=True, null=True)),
        migrations.AddField(
            model_name="systemfeedback",
            name="device",
            field=models.CharField(blank=True, choices=[("phone", "Phone"), ("computer", "Computer")], max_length=8),
        ),
        migrations.AddField(model_name="systemfeedback", name="screenshot", field=models.FileField(blank=True, upload_to="system-feedback/%Y/%m/")),
        migrations.AddField(model_name="systemfeedback", name="screenshot_type", field=models.CharField(blank=True, max_length=32)),
        migrations.AlterField(
            model_name="systemfeedback",
            name="category",
            field=models.CharField(choices=[("idea", "Idea"), ("problem", "Problem"), ("praise", "Praise"), ("question", "Question")], max_length=16),
        ),
    ]
