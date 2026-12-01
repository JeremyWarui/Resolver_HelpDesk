"""The issue catalogue (7.1): items with problems under them, where each is shown, and the CSV import."""

import io
from pathlib import Path

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.urls import reverse

from apps.org.catalogue import CatalogueError, import_csv
from apps.org.models import Item, ServiceItem
from apps.tickets.models import Ticket

from . import factories

pytestmark = pytest.mark.django_db

HEADER = "code,trade,item,problem,shown_in,notes\n"
REAL = Path(__file__).resolve().parents[1] / "apps" / "org" / "data" / "issue_catalogue.csv"


@pytest.fixture
def types(db):
    for code, name in (("hostel", "Hostel"), ("office_block", "Office Block"), ("building", "Building"),
                       ("residential", "Staff Quarters"), ("equipment", "Equipment"), ("grounds", "Grounds / Field")):
        factories.make_facility_type(code, name)


@pytest.fixture
def trades(plumbing, electrical):
    factories.make_trade("Carpentry", "CARP")
    factories.make_trade("Masonry", "MAS")
    factories.make_trade("Painting", "PAINT")


def test_the_supplied_catalogue_imports_as_62_items_and_205_problems(types, trades):
    report = import_csv(REAL.read_text(encoding="utf-8-sig"))

    assert (report["items_added"], report["problems_added"]) == (62, 205)
    assert Item.objects.count() == 62 and ServiceItem.objects.filter(item__isnull=False).count() == 205
    basin = Item.objects.get(name="Hand wash basin")
    assert sorted(basin.facility_types.values_list("code", flat=True)) == ["building", "hostel", "office_block", "residential"]


def test_importing_again_matches_every_row_and_adds_nothing(types, trades):
    import_csv(REAL.read_text(encoding="utf-8-sig"))

    report = import_csv(REAL.read_text(encoding="utf-8-sig"))

    assert report == {"items_added": 0, "problems_added": 0, "problems_matched": 205, "retired": 0}


def test_a_row_matches_without_case_or_spacing_and_updates_where_its_item_is_shown(types, plumbing):
    import_csv(HEADER + 'P1,Plumbing,Hand wash basin,Tap dripping,"Hostel, Building",\n')

    report = import_csv(HEADER + 'P1,plumbing, hand  wash basin ,tap DRIPPING,Office block,\n')

    assert (report["problems_added"], report["problems_matched"]) == (0, 1)
    assert list(Item.objects.get().facility_types.values_list("code", flat=True)) == ["office_block"]


def test_nothing_is_deleted_and_older_issues_are_turned_off_their_jobs_keep_them(
    types, plumbing, requester, nrb, priorities
):
    old = factories.make_service_item(plumbing, "Leaking tap or pipe")
    job = factories.make_ticket(requester, nrb, plumbing, service_item=old)
    import_csv(HEADER + "P1,Plumbing,Hand wash basin,Tap dripping,Hostel,\n")

    report = import_csv(HEADER + "P1,Plumbing,Shower,Leaking,Hostel,\n")

    old.refresh_from_db()
    assert report["retired"] == 0 and old.is_active is False
    assert ServiceItem.objects.filter(name="Tap dripping").exists()  # not in the second file, still there
    job.refresh_from_db()
    assert job.service_item == old


def test_a_safety_risk_note_marks_a_new_problem_urgent_and_an_other_item_asks_for_a_description(types, plumbing):
    import_csv(HEADER + 'P1,Plumbing,Leaks & flooding,Bathroom or room flooding,Hostel,"Safety risk; HOS to set High or Critical"\n'
               "P2,Plumbing,Other plumbing,Describe the problem,Hostel,Catch-all\n")

    flooding = ServiceItem.objects.get(name="Bathroom or room flooding")
    other = ServiceItem.objects.get(name="Describe the problem")
    assert (flooding.urgent, flooding.asks_description) == (True, False)
    assert (other.urgent, other.asks_description) == (False, True)


def test_the_admins_choice_of_urgent_survives_another_import(types, plumbing):
    row = 'P1,Plumbing,Leaks & flooding,Bathroom or room flooding,Hostel,"Safety risk"\n'
    import_csv(HEADER + row)
    ServiceItem.objects.filter(name="Bathroom or room flooding").update(urgent=False)

    import_csv(HEADER + row)

    assert ServiceItem.objects.get(name="Bathroom or room flooding").urgent is False


@pytest.mark.parametrize("text, said", [
    ("trade,item\n", "no problem, shown_in column"),
    (HEADER + "P1,Plumbing,,Leaking,Hostel,\n", "Row 2 needs a kind of work, an item and a problem"),
    (HEADER + "P1,Plumbing,Basin,Leaking,Garage,\n", "Row 2 is shown in garage"),
    (HEADER + "P1,Welding,Gate,Broken,Hostel,\n", "Row 2's kind of work, Welding"),
])
def test_a_file_that_cannot_be_imported_says_which_row_and_changes_nothing(types, plumbing, text, said):
    with pytest.raises(CatalogueError, match=said):
        import_csv(text + "P9,Plumbing,Shower,Leaking,Hostel,\n" if text.startswith("code") else text)

    assert not Item.objects.exists()


def test_the_admin_imports_from_the_catalogue_page_and_no_one_else_may(
    api, admin_user, manager, nrb_hos, types, plumbing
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


def test_the_command_imports_the_supplied_catalogue(types, trades):
    call_command("import_catalogue", stdout=io.StringIO())

    assert ServiceItem.objects.filter(item__isnull=False).count() == 205


def test_the_catalogue_serves_each_problems_item_where_it_is_shown_and_its_flags(api, requester, types, plumbing):
    import_csv(HEADER + 'P1,Plumbing,Leaks & flooding,Bathroom or room flooding,"Hostel, Building","Safety risk"\n')
    api.force_authenticate(requester)

    body = api.get(reverse("catalog-tree")).json()
    (trade,) = [t for t in (body["results"] if isinstance(body, dict) else body) if t["name"] == "Plumbing"]
    (problem,) = [p for p in trade["items"] if p["name"] == "Bathroom or room flooding"]

    assert problem["item"] == "Leaks & flooding" and sorted(problem["shown_in"]) == ["building", "hostel"]
    assert (problem["urgent"], problem["asks_description"]) == (True, False)


def _raise(api, user, problem, facility, description=""):
    api.force_authenticate(user)
    job = {"service_item": problem.pk, "location": {"facility": facility.pk, "detail": "Room 4"}, "description": description}
    return api.post(reverse("job-card-create"), {"jobs": [job]}, format="json")


def test_an_other_problem_needs_a_description(api, requester, nrb, types, plumbing, priorities):
    import_csv(HEADER + "P1,Plumbing,Other plumbing,Describe the problem,Building,\n")
    other = ServiceItem.objects.get(name="Describe the problem")
    block = factories.make_facility(nrb)

    assert _raise(api, requester, other, block).status_code == 400
    assert _raise(api, requester, other, block, "Drain smells").status_code == 201


def test_a_problem_is_raised_only_at_a_facility_type_it_is_shown_in(api, requester, nrb, types, plumbing, priorities):
    import_csv(HEADER + "P1,Plumbing,Pump,Not pumping,Equipment,\n")
    pump = ServiceItem.objects.get(name="Not pumping")

    response = _raise(api, requester, pump, factories.make_facility(nrb))

    assert response.status_code == 400 and "not offered at a building" in str(response.json())


def test_a_job_on_an_urgent_problem_is_urgent_as_raised(api, requester, nrb, types, plumbing, priorities):
    import_csv(HEADER + 'P1,Plumbing,Leaks & flooding,Bathroom or room flooding,Building,"Safety risk"\n')
    flooding = ServiceItem.objects.get(name="Bathroom or room flooding")

    created = _raise(api, requester, flooding, factories.make_facility(nrb))
    ServiceItem.objects.filter(pk=flooding.pk).update(urgent=False)  # a later change leaves the job as it was

    job = Ticket.objects.get(pk=created.json()["jobs"][0]["id"])
    assert job.urgent is True
    api.force_authenticate(requester)
    assert api.get(reverse("ticket-list"), {"mine": "1"}).json()["results"][0]["urgent"] is True


def test_the_sheet_reads_how_often_each_problem_was_raised_at_a_facility(api, requester, nrb, types, plumbing, priorities):
    import_csv(HEADER + "P1,Plumbing,Hand wash basin,Tap dripping,Building,\n"
               "P2,Plumbing,Hand wash basin,Blocked,Building,\n")
    tap, blocked = ServiceItem.objects.get(name="Tap dripping"), ServiceItem.objects.get(name="Blocked")
    block, other = factories.make_facility(nrb), factories.make_facility(nrb, "Library")
    for _ in range(3):
        factories.make_ticket(requester, nrb, plumbing, service_item=tap, facility=block)
    factories.make_ticket(requester, nrb, plumbing, service_item=blocked, facility=other)
    api.force_authenticate(requester)

    counts = api.get(reverse("catalog-counts"), {"facility": block.pk}).json()

    assert counts == {str(tap.pk): 3}
    assert api.get(reverse("catalog-counts"), {"facility": "abc"}).status_code == 400
