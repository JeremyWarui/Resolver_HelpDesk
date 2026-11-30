"""The database comes from DATABASE_URL and nothing else."""

import json
import os
import subprocess
import sys
import textwrap
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent


def _settings_database(**env):
    script = (
        "import json, resolver.settings as s; "
        "print(json.dumps(s.DATABASES['default'], default=str))"
    )
    run = subprocess.run(
        [sys.executable, "-c", script],
        cwd=BACKEND,
        env={**os.environ, "SECRET_KEY": "test", **env},
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(run.stdout.strip().splitlines()[-1])


def test_the_url_names_the_database_and_a_percent_encoded_password_decodes():
    db = _settings_database(
        DATABASE_URL="postgres://resolver:p%40ss%3Aword@db.example:6543/helpdesk",
        DB_NAME="ignored",
        DB_HOST="ignored",
    )

    assert db["ENGINE"] == "django.db.backends.postgresql"
    assert db["NAME"] == "helpdesk"
    assert db["USER"] == "resolver"
    assert db["PASSWORD"] == "p@ss:word"
    assert db["HOST"] == "db.example"
    assert db["PORT"] == 6543
    assert db["CONN_HEALTH_CHECKS"] is True


def test_settings_refuse_to_load_without_a_database_url():
    run = subprocess.run(
        [sys.executable, "-c", "import resolver.settings"],
        cwd=BACKEND,
        env={**os.environ, "SECRET_KEY": "test", "DATABASE_URL": ""},
        capture_output=True,
        text=True,
    )

    assert run.returncode != 0
    assert "DATABASE_URL environment variable is not set" in run.stderr


def test_a_sqlite_file_takes_the_write_lock_up_front_and_waits_for_it():
    db = _settings_database(DATABASE_URL="sqlite:///e2e.sqlite3")

    assert db["OPTIONS"] == {"transaction_mode": "IMMEDIATE", "timeout": 20}


def test_two_writers_on_a_sqlite_file_queue_instead_of_failing(tmp_path):
    """A transaction that reads, then writes while another thread writes, both commit."""
    script = textwrap.dedent("""
        import threading, time, django
        django.setup()
        from django.db import connection, transaction

        with connection.cursor() as c:
            c.execute("CREATE TABLE t (n integer)")
            c.execute("INSERT INTO t VALUES (0)")
        connection.close()
        errors, read = [], threading.Event()

        def request():
            try:
                with transaction.atomic():
                    with connection.cursor() as c:
                        c.execute("SELECT n FROM t")
                        read.set()
                        time.sleep(0.3)
                        c.execute("UPDATE t SET n = n + 1")
            except Exception as e:
                errors.append(repr(e))
            finally:
                connection.close()

        def mailer():
            read.wait(5)
            try:
                with connection.cursor() as c:
                    c.execute("UPDATE t SET n = n + 1")
            except Exception as e:
                errors.append(repr(e))
            finally:
                connection.close()

        threads = [threading.Thread(target=f) for f in (request, mailer)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        with connection.cursor() as c:
            c.execute("SELECT n FROM t")
            print(errors, c.fetchone()[0])
    """)
    run = subprocess.run(
        [sys.executable, "-c", script],
        cwd=BACKEND,
        env={**os.environ, "SECRET_KEY": "test", "DJANGO_SETTINGS_MODULE": "resolver.settings",
             "DATABASE_URL": f"sqlite:///{(tmp_path / 'two.sqlite3').as_posix()}"},
        capture_output=True,
        text=True,
        check=True,
    )

    assert run.stdout.strip().splitlines()[-1] == "[] 2"
