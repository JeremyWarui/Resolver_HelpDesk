"""The issue catalogue: items with problems under them, where each is shown, and the CSV import."""

from pathlib import Path

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse

from apps.org.catalogue import CatalogueError, import_csv
from apps.org.models import Item, ServiceItem

from . import factories

pytestmark = pytest.mark.django_db

HEADER = "code,trade,item,problem,shown_in,notes\n"
REAL = Path(__file__).resolve().parents[1] / "apps" / "org" / "data" / "issue_catalogue.csv"


@pytest.fixture
def trades(plumbing, electrical):
    factories.make_trade("Carpentry", "CARP")
    factories.make_trade("Masonry", "MAS")
    factories.make_trade("Painting", "PAINT")


def test_the_supplied_catalogue_imports_as_63_items_and_205_problems(facility_types, trades):
    report = import_csv(REAL.read_text(encoding="utf-8-sig"))

    assert (report["items_added"], report["problems_added"]) == (63, 205)
    assert Item.objects.count() == 63 and ServiceItem.objects.filter(item__isnull=False).count() == 205
    basin = Item.objects.get(name="Hand wash basin")
    assert sorted(basin.facility_types.values_list("code", flat=True)) == ["building", "hostel", "office_block", "residential"]
    # Conference centres are Buildings; auditorium seats are not in hostels or staff quarters.
    seating = Item.objects.get(name="Auditorium seating")
    assert sorted(seating.facility_types.values_list("code", flat=True)) == ["building", "office_block"]


def test_importing_again_matches_every_row_and_adds_nothing(facility_types, trades):
    import_csv(REAL.read_text(encoding="utf-8-sig"))

    report = import_csv(REAL.read_text(encoding="utf-8-sig"))

    assert report == {"items_added": 0, "problems_added": 0, "problems_updated": 0, "problems_matched": 205, "dropped": 0, "retired": 0}


def test_a_problem_the_file_drops_and_older_issues_are_turned_off_and_their_jobs_keep_them(
    facility_types, plumbing, requester, nrb, priorities
):
    old = factories.make_service_item(plumbing, "Leaking tap or pipe")
    job = factories.make_ticket(requester, nrb, plumbing, service_item=old)
    assert import_csv(HEADER + "P1,Plumbing,Hand wash basin,Tap dripping,Hostel,\n")["retired"] == 1
    tap = ServiceItem.objects.get(name="Tap dripping")
    tap_job = factories.make_ticket(requester, nrb, plumbing, service_item=tap)

    report = import_csv(HEADER + "P2,Plumbing,Shower,Leaking,Hostel,\n")

    old.refresh_from_db()
    tap.refresh_from_db()
    job.refresh_from_db()
    tap_job.refresh_from_db()
    assert (report["dropped"], report["retired"]) == (1, 0) and (old.is_active, tap.is_active) == (False, False)
    assert (job.service_item_id, tap_job.service_item_id) == (old.pk, tap.pk)
    assert ServiceItem.objects.count() == 3  # turned off, never deleted


@pytest.mark.parametrize("text, said", [
    ("trade,item\n", "no code, problem, shown_in column"),
    (HEADER + "P1,Plumbing,,Leaking,Hostel,\n", "Row 2 needs a code, a kind of work, an item and a problem"),
    (HEADER + ",Plumbing,Basin,Leaking,Hostel,\n", "Row 2 needs a code"),
    (HEADER + "P1,Plumbing,Basin,,Hostel,\n", "Row 2 needs a code, a kind of work, an item and a problem"),
    (HEADER + "P1,Plumbing,Basin,Leaking,Hostel,\np1,Plumbing,Basin,Dripping,Hostel,\n", "Row 3 has the code p1, which row 2 has"),
    (HEADER + "P1,Plumbing,Basin,Leaking,Garage,\n", "Row 2 is shown in garage"),
    (HEADER + "P1,Welding,Gate,Broken,Hostel,\n", "Row 2's kind of work, Welding"),
    (HEADER + "P1,Plumbing,Basin,Leaking,,\n", "Row 2 needs where the item is shown"),
    (HEADER + "P1,Plumbing,Basin,Leak\x00ing,Hostel,\n", "Row 2 holds a character a CSV cannot"),
    (HEADER + f"P1,Plumbing,Basin,{'x' * 201},Hostel,\n", "Row 2's problem is longer than 200 characters"),
    (HEADER + f"P1,Plumbing,{'x' * 201},Leaking,Hostel,\n", "Row 2's item is longer than 200 characters"),
    (HEADER + f"{'P' * 41},Plumbing,Basin,Leaking,Hostel,\n", "Row 2's code is longer than 40 characters"),
])
def test_a_file_that_cannot_be_imported_says_which_row_and_changes_nothing(facility_types, plumbing, text, said):
    with pytest.raises(CatalogueError, match=said):
        import_csv(text + "P9,Plumbing,Shower,Leaking,Hostel,\n" if text.startswith("code") else text)

    assert not Item.objects.exists()


def test_the_admin_imports_from_the_catalogue_page_and_no_one_else_may(
    api, admin_user, manager, nrb_hos, facility_types, plumbing
):
    upload = lambda: SimpleUploadedFile("c.csv", (HEADER + "P1,Plumbing,Shower,Leaking,Hostel,\n").encode())  # noqa: E731
    for user in (manager, nrb_hos):
        api.force_authenticate(user)
        assert api.post(reverse("catalogue-import"), {"file": upload()}, format="multipart").status_code == 403

    api.force_authenticate(admin_user)
    response = api.post(reverse("catalogue-import"), {"file": upload()}, format="multipart")
    bad = api.post(reverse("catalogue-import"), {"file": SimpleUploadedFile("c.csv", b"trade\n")}, format="multipart")

    assert response.status_code == 200 and response.json()["problems_added"] == 1
    assert bad.status_code == 400 and "column" in str(bad.json()["file"])


# ─── The admin's catalogue ──────────────────────────────────────────────────


def test_an_import_leaves_what_the_admin_sets_and_the_problems_the_admin_added(api, admin_user, facility_types, plumbing, priorities):
    import_csv(HEADER + "P1,Plumbing,Shower,Leaking,Hostel,\n")
    leak = ServiceItem.objects.get()
    api.force_authenticate(admin_user)
    api.patch(reverse("serviceitem-detail", args=[leak.pk]), {"is_active": False, "default_priority": priorities[3].pk}, format="json")
    assert api.post(reverse("serviceitem-list"), {"item_id": leak.item_id, "name": "No hot water"}, format="json").status_code == 201

    import_csv(HEADER + "P1,Plumbing,Shower,Leaking,Hostel,\n")

    leak.refresh_from_db()
    assert (leak.is_active, leak.default_priority) == (False, priorities[3])
    assert ServiceItem.objects.get(name="No hot water").is_active
