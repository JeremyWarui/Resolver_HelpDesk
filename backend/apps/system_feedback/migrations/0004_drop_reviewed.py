from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [("system_feedback", "0003_status_from_reviewed")]

    operations = [
        migrations.RemoveIndex(model_name="systemfeedback", name="system_feed_reviewe_2023e3_idx"),
        migrations.RemoveField(model_name="systemfeedback", name="reviewed"),
        migrations.AddIndex(model_name="systemfeedback", index=models.Index(fields=["status"], name="system_feed_status_072ff5_idx")),
    ]
