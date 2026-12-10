"""Drops the table of Django's session app, which a token-only API never used."""

from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [("accounts", "0004_remove_roleassignment_assigned_at_and_more")]

    operations = [migrations.RunSQL("DROP TABLE IF EXISTS django_session", reverse_sql=migrations.RunSQL.noop)]
