"""The ticket row: its number, location, rating, resolution target and handover."""

import re

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.urls import reverse

from tests import factories

pytestmark = pytest.mark.django_db

TICKET_NO = re.compile(r"^JC-[A-Z]{2,10}-\d{5}/\d+$")


def test_the_ticket_number_names_the_campus_and_is_unique(
    requester, msa_requester, nrb, msa, electrical, priorities
):
    """The card's number is allocated from the pk its insert hands back, so a
    job's `<card_no>/<n>` is unique by construction."""
    nairobi = factories.make_ticket(requester, nrb, electrical)
    mombasa = factories.make_ticket(msa_requester, msa, electrical)

    assert TICKET_NO.match(nairobi.ticket_no), nairobi.ticket_no
    assert nairobi.ticket_no.startswith(f"JC-{nrb.code.upper()}-")
    assert mombasa.ticket_no.startswith(f"JC-{msa.code.upper()}-")
    assert nairobi.ticket_no != mombasa.ticket_no


def test_the_ticket_list_joins_few_tables_and_reads_in_a_fixed_number_of_queries(
    api, nrb_hos, requester, nrb, electrical, priorities
):
    api.force_authenticate(nrb_hos)

    def read():
        with CaptureQueriesContext(connection) as queries:
            rows = api.get(reverse("ticket-list")).json()["results"]
        return rows, [q["sql"] for q in queries]

    factories.make_ticket(requester, nrb, electrical)
    _, one = read()
    for _ in range(4):
        factories.make_ticket(requester, nrb, electrical)
    rows, five = read()

    assert len(rows) == 5
    assert len(five) == len(one)
    # PostgreSQL's planning time climbs steeply with each table joined.
    assert max(sql.count(" JOIN ") for sql in five) <= 4


def _row(api, user, **params):
    api.force_authenticate(user)
    return api.get(reverse("ticket-list"), params).json()["results"][0]


def test_the_requester_never_reads_the_handover(api, nrb_hos, nrb_electrician, requester, nrb_electrical_ticket):
    factories.assign_ok(api, nrb_hos, nrb_electrical_ticket, nrb_electrician, "Bring the long ladder.")

    assert _row(api, requester)["handover_note"] == ""
    assert _row(api, requester, mine="1")["handover_note"] == ""
