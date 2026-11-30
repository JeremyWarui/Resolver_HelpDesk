from django.db import migrations, models


def mark_existing_as_done(apps, schema_editor):
    # Messages written before email existed are not news by email.
    apps.get_model("notifications", "Notification").objects.update(emailed=True)


class Migration(migrations.Migration):

    dependencies = [
        ('notifications', '0003_feedback_replied'),
    ]

    operations = [
        migrations.AddField(
            model_name='notification',
            name='emailed_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='notification',
            name='emailed',
            field=models.BooleanField(db_default=False, default=False),
        ),
        migrations.AddIndex(
            model_name='notification',
            index=models.Index(fields=['emailed', 'created_at'], name='notificatio_emailed_137c57_idx'),
        ),
        migrations.RunPython(mark_existing_as_done, migrations.RunPython.noop),
    ]
