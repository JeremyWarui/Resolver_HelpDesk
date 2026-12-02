"""The issue catalogue (7.1): items with problems under them, where each is shown, and the CSV import."""

import io
from pathlib import Path

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import CommandError, call_command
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

    assert report == {"items_added": 0, "problems_added": 0, "problems_updated": 0, "problems_matched": 205, "dropped": 0, "retired": 0}


def test_a_row_matches_its_problem_by_code_and_the_file_names_it_and_shows_its_item(types, plumbing):
    import_csv(HEADER + 'P1,Plumbing,Hand wash basin,Tap dripping,"Hostel, Building",\n')

    report = import_csv(HEADER + 'P1,plumbing, hand  wash basin ,Tap  dripping fast,Office block,\n')

    assert (report["items_added"], report["problems_added"], report["problems_updated"]) == (0, 0, 1)
    assert ServiceItem.objects.get().name == "Tap dripping fast"
    assert list(Item.objects.get().facility_types.values_list("code", flat=True)) == ["office_block"]


def test_a_problem_the_file_drops_and_older_issues_are_turned_off_and_their_jobs_keep_them(
    types, plumbing, requester, nrb, priorities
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
    ("trade,item\n", "no code, problem, shown_in column"),
    (HEADER + "P1,Plumbing,,Leaking,Hostel,\n", "Row 2 needs a code, a kind of work, an item and a problem"),
    (HEADER + ",Plumbing,Basin,Leaking,Hostel,\n", "Row 2 needs a code"),
    (HEADER + "P1,Plumbing,Basin,Leaking,Hostel,\np1,Plumbing,Basin,Dripping,Hostel,\n", "Row 3 has the code p1, which row 2 has"),
    (HEADER + "P1,Plumbing,Basin,,Hostel,\n", "Row 2 needs a code, a kind of work, an item and a problem"),
    (HEADER + "P1,Plumbing,Basin,Leaking,Garage,\n", "Row 2 is shown in garage"),
    (HEADER + "P1,Welding,Gate,Broken,Hostel,\n", "Row 2's kind of work, Welding"),
    (HEADER + "P1,Plumbing,Basin,Leaking,,\n", "Row 2 needs where the item is shown"),
    (HEADER + "P1,Plumbing,Basin,Leak\x00ing,Hostel,\n", "Row 2 holds a character a CSV cannot"),
    (HEADER + f"P1,Plumbing,Basin,{'x' * 201},Hostel,\n", "Row 2's problem is longer than 200 characters"),
    (HEADER + f"P1,Plumbing,{'x' * 201},Leaking,Hostel,\n", "Row 2's item is longer than 200 characters"),
    (HEADER + f"{'P' * 41},Plumbing,Basin,Leaking,Hostel,\n", "Row 2's code is longer than 40 characters"),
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


# ─── The admin's catalogue (7.3) ────────────────────────────────────────────


def test_the_admins_catalogue_lists_each_trades_items_and_each_problems_item(api, admin_user, types, plumbing):
    import_csv(HEADER + 'P1,Plumbing,Shower,Leaking,"Hostel, Building",\n')
    api.force_authenticate(admin_user)

    (trade,) = [t for t in api.get(reverse("trade-list")).json() if t["name"] == "Plumbing"]

    assert [(i["name"], sorted(i["shown_in"])) for i in trade["catalogue_items"]] == [("Shower", ["building", "hostel"])]
    (problem,) = [p for p in trade["items"] if p["name"] == "Leaking"]
    assert problem["item_id"] == trade["catalogue_items"][0]["id"]


def test_a_problem_moved_to_another_item_takes_that_items_kind_of_work(api, admin_user, types, plumbing, electrical):
    import_csv(HEADER + "P1,Plumbing,Shower,Leaking,Hostel,\nE1,Electrical,Water heater / boiler,Not working,Hostel,\n")
    leak = ServiceItem.objects.get(name="Leaking")
    heater = Item.objects.get(name="Water heater / boiler")
    api.force_authenticate(admin_user)

    response = api.patch(reverse("serviceitem-detail", args=[leak.pk]), {"item_id": heater.pk}, format="json")

    leak.refresh_from_db()
    assert response.status_code == 200 and (leak.item, leak.trade) == (heater, electrical)


def test_rows_of_one_item_that_disagree_on_where_it_is_shown_are_refused(types, plumbing):
    with pytest.raises(CatalogueError, match="Row 3 shows Shower somewhere other than row 2"):
        import_csv(HEADER + 'P1,Plumbing,Shower,Leaking,"Hostel, Building",\nP2,Plumbing,Shower,No water,Hostel,\n')

    assert not Item.objects.exists()


def test_a_problem_moved_into_an_other_item_asks_for_a_description_and_out_of_it_stops(api, admin_user, types, plumbing):
    import_csv(HEADER + "P1,Plumbing,Shower,Leaking,Hostel,\nP2,Plumbing,Other plumbing,Something else,Hostel,\n")
    leak = ServiceItem.objects.get(name="Leaking")
    shower, other = Item.objects.get(name="Shower"), Item.objects.get(name="Other plumbing")
    api.force_authenticate(admin_user)
    url = reverse("serviceitem-detail", args=[leak.pk])

    api.patch(url, {"item_id": other.pk}, format="json")
    leak.refresh_from_db()
    assert leak.asks_description

    api.patch(url, {"item_id": shower.pk}, format="json")
    leak.refresh_from_db()
    assert not leak.asks_description


def test_a_problem_cannot_join_an_item_that_already_has_one_of_that_name(api, admin_user, types, plumbing):
    import_csv(HEADER + "P1,Plumbing,Shower,Leaking,Hostel,\nP2,Plumbing,Hand wash basin,Leaking,Hostel,\n")
    basin_leak = ServiceItem.objects.get(name="Leaking", item__name="Hand wash basin")
    api.force_authenticate(admin_user)

    response = api.patch(
        reverse("serviceitem-detail", args=[basin_leak.pk]), {"item_id": Item.objects.get(name="Shower").pk}, format="json",
    )

    assert response.status_code == 400 and "already has that problem" in response.json()["name"][0]


def test_a_problem_added_by_hand_needs_an_item(api, admin_user, types, plumbing):
    api.force_authenticate(admin_user)

    response = api.post(reverse("serviceitem-list"), {"trade": plumbing.pk, "name": "Loose"}, format="json")

    assert response.status_code == 400 and "item_id" in response.json()


def test_saving_a_problem_sets_where_its_item_is_shown_and_no_one_else_may(api, admin_user, manager, types, plumbing):
    import_csv(HEADER + 'P1,Plumbing,Shower,Leaking,"Hostel, Building",\n')
    url = reverse("serviceitem-detail", args=[ServiceItem.objects.get().pk])
    shower = Item.objects.get()

    api.force_authenticate(manager)
    assert api.patch(url, {"shown_in": ["hostel"]}, format="json").status_code == 403
    api.force_authenticate(admin_user)
    assert api.patch(url, {"shown_in": ["hostel", "equipment"]}, format="json").status_code == 200

    assert sorted(shower.facility_types.values_list("code", flat=True)) == ["equipment", "hostel"]
    assert api.patch(url, {"shown_in": ["garage"]}, format="json").status_code == 400
    assert api.patch(url, {"shown_in": []}, format="json").status_code == 400


def test_a_refused_problem_leaves_its_item_shown_where_it_was(api, admin_user, types, plumbing):
    import_csv(HEADER + "P1,Plumbing,Shower,Leaking,Hostel,\n")
    shower = Item.objects.get()
    api.force_authenticate(admin_user)

    response = api.post(
        reverse("serviceitem-list"),
        {"trade": plumbing.pk, "item_id": shower.pk, "name": "leaking", "shown_in": ["hostel", "building"]}, format="json",
    )

    assert response.status_code == 400 and "already has that problem" in response.json()["name"][0]
    assert list(shower.facility_types.values_list("code", flat=True)) == ["hostel"]


def test_a_problem_cannot_be_renamed_to_a_name_its_item_already_has(api, admin_user, types, plumbing):
    import_csv(HEADER + "P1,Plumbing,Shower,Leaking,Hostel,\nP2,Plumbing,Shower,No water,Hostel,\n")
    api.force_authenticate(admin_user)

    response = api.patch(
        reverse("serviceitem-detail", args=[ServiceItem.objects.get(name="No water").pk]), {"name": "Leaking"}, format="json",
    )

    assert response.status_code == 400


def test_an_import_shows_each_item_where_the_file_says_over_the_admins_change(api, admin_user, types, plumbing):
    import_csv(HEADER + "P1,Plumbing,Shower,Leaking,Hostel,\n")
    api.force_authenticate(admin_user)
    api.patch(reverse("serviceitem-detail", args=[ServiceItem.objects.get().pk]), {"shown_in": ["building"]}, format="json")

    import_csv(HEADER + "P1,Plumbing,Shower,Leaking,Hostel,\nP2,Plumbing,Shower,No water,Hostel,\n")

    assert list(Item.objects.get().facility_types.values_list("code", flat=True)) == ["hostel"]


def test_rows_that_name_a_place_twice_still_agree(types, plumbing):
    import_csv(HEADER + 'P1,Plumbing,Shower,Leaking,"Hostel, Hostel",\nP2,Plumbing,Shower,No water,Hostel,\n')

    assert ServiceItem.objects.filter(item__name="Shower").count() == 2


def test_a_problem_added_by_hand_takes_its_items_kind_of_work_and_sets_where_it_is_shown(api, admin_user, types, plumbing):
    import_csv(HEADER + "P1,Plumbing,Shower,Leaking,Hostel,\n")
    shower = Item.objects.get()
    api.force_authenticate(admin_user)

    response = api.post(
        reverse("serviceitem-list"), {"item_id": shower.pk, "name": "No pressure", "shown_in": ["hostel", "building"]}, format="json",
    )

    assert response.status_code == 201
    assert ServiceItem.objects.get(name="No pressure").trade == plumbing
    assert sorted(shower.facility_types.values_list("code", flat=True)) == ["building", "hostel"]


def test_an_issue_from_before_the_catalogue_is_not_shown_by_place(api, admin_user, types, plumbing):
    older = ServiceItem.objects.create(trade=plumbing, name="Leaking tap or pipe")
    api.force_authenticate(admin_user)

    response = api.patch(reverse("serviceitem-detail", args=[older.pk]), {"shown_in": ["hostel"]}, format="json")

    assert response.status_code == 400


def test_a_problem_named_again_with_other_spacing_or_case_is_refused_and_a_new_name_is_tidied(api, admin_user, types, plumbing):
    import_csv(HEADER + "P1,Plumbing,Shower,No water,Hostel,\n")
    shower = Item.objects.get()
    api.force_authenticate(admin_user)
    url = reverse("serviceitem-list")

    assert api.post(url, {"item_id": shower.pk, "name": "  no   WATER "}, format="json").status_code == 400
    assert api.post(url, {"item_id": shower.pk, "name": " Low   pressure "}, format="json").status_code == 201
    assert ServiceItem.objects.filter(name="Low pressure").exists()


def test_only_the_desk_roles_read_the_admins_catalogue_and_no_one_writes_it(
    api, admin_user, manager, nrb_hod, nrb_hos, requester, nrb, types, plumbing
):
    technician = factories.make_technician("e2e.fundi", nrb, [plumbing])
    url = reverse("trade-list")
    for person, status in [(admin_user, 200), (manager, 200), (nrb_hod, 200), (nrb_hos, 200), (technician, 403), (requester, 403)]:
        api.force_authenticate(person)
        assert api.get(url).status_code == status, person

    api.force_authenticate(admin_user)
    assert api.post(url, {"name": "Welding", "code": "WELD"}, format="json").status_code == 403


def test_a_problem_jobs_have_used_stays_in_its_kind_of_work(api, admin_user, requester, nrb, types, plumbing, electrical, priorities):
    import_csv(HEADER + "P1,Plumbing,Shower,Leaking,Hostel,\nP2,Plumbing,Toilet,Blocked,Hostel,\nE1,Electrical,Water heater / boiler,Not working,Hostel,\n")
    leak = ServiceItem.objects.get(name="Leaking")
    factories.make_ticket(requester, nrb, plumbing, service_item=leak)
    api.force_authenticate(admin_user)
    url = reverse("serviceitem-detail", args=[leak.pk])

    assert api.patch(url, {"item_id": Item.objects.get(name="Water heater / boiler").pk}, format="json").status_code == 400
    assert api.patch(url, {"item_id": Item.objects.get(name="Toilet").pk}, format="json").status_code == 200
    leak.refresh_from_db()
    assert leak.trade == plumbing


def test_a_problem_imported_before_codes_takes_its_code_by_item_and_name(types, plumbing):
    import_csv(HEADER + "P1,Plumbing,Shower,Leaking,Hostel,\n")
    ServiceItem.objects.update(code=None)

    report = import_csv(HEADER + "PLUMB-07-01,Plumbing,Shower,Leaking,Hostel,\n")

    assert (report["problems_added"], report["problems_updated"]) == (0, 1)
    assert ServiceItem.objects.get().code == "PLUMB-07-01"


def test_a_row_moves_its_problem_to_another_item_and_kind_of_work_while_no_job_has_used_it(types, plumbing, electrical):
    import_csv(HEADER + "P1,Plumbing,Shower,Hot water not working,Hostel,\n")

    import_csv(HEADER + "P1,Electrical,Water heater / boiler,Not heating,Hostel,\n")

    moved = ServiceItem.objects.get()
    assert (moved.name, moved.item.name, moved.trade) == ("Not heating", "Water heater / boiler", electrical)


def test_a_row_cannot_move_a_used_problem_to_another_kind_of_work(types, plumbing, electrical, requester, nrb, priorities):
    import_csv(HEADER + "P1,Plumbing,Shower,Hot water not working,Hostel,\n")
    factories.make_ticket(requester, nrb, plumbing, service_item=ServiceItem.objects.get())

    with pytest.raises(CatalogueError, match="Row 2 moves Hot water not working to Electrical"):
        import_csv(HEADER + "P1,Electrical,Water heater / boiler,Not heating,Hostel,\n")

    assert ServiceItem.objects.get().trade == plumbing and not Item.objects.filter(name="Water heater / boiler").exists()


def test_a_row_cannot_rename_a_problem_to_one_its_item_has_already(types, plumbing):
    import_csv(HEADER + "P1,Plumbing,Shower,Leaking,Hostel,\n")
    ServiceItem.objects.create(trade=plumbing, item=Item.objects.get(), name="Dripping")

    with pytest.raises(CatalogueError, match="Row 2 names Dripping under Shower"):
        import_csv(HEADER + "P1,Plumbing,Shower,Dripping,Hostel,\n")


def test_an_import_leaves_what_the_admin_sets_and_the_problems_the_admin_added(api, admin_user, types, plumbing, priorities):
    import_csv(HEADER + "P1,Plumbing,Shower,Leaking,Hostel,\n")
    leak = ServiceItem.objects.get()
    api.force_authenticate(admin_user)
    api.patch(reverse("serviceitem-detail", args=[leak.pk]), {"is_active": False, "urgent": True, "default_priority": priorities[3].pk}, format="json")
    assert api.post(reverse("serviceitem-list"), {"item_id": leak.item_id, "name": "No hot water"}, format="json").status_code == 201

    import_csv(HEADER + "P1,Plumbing,Shower,Leaking,Hostel,\n")

    leak.refresh_from_db()
    assert (leak.is_active, leak.urgent, leak.default_priority) == (False, True, priorities[3])
    assert ServiceItem.objects.get(name="No hot water").is_active


def test_a_file_naming_one_problem_twice_is_refused_by_the_api_as_a_bad_file(api, admin_user, types, plumbing):
    api.force_authenticate(admin_user)
    text = HEADER + "P1,Plumbing,Tap,Leaking,Hostel,\nP2,Plumbing, tap ,LEAKING,Hostel,\n"
    upload = SimpleUploadedFile("catalogue.csv", text.encode(), content_type="text/csv")

    response = api.post(reverse("catalogue-import"), {"file": upload}, format="multipart")

    assert response.status_code == 400 and "Row 3 has tap: LEAKING, which row 2 has already" in str(response.json())
    assert not ServiceItem.objects.exists()


def test_a_problem_the_file_numbers_anew_takes_its_new_code(types, plumbing):
    import_csv(HEADER + "P1,Plumbing,Tap,Leaking,Hostel,\n")

    report = import_csv(HEADER + "P9,Plumbing,Tap,Leaking,Hostel,\n")

    assert (report["problems_added"], report["problems_updated"], report["dropped"]) == (0, 1, 0)
    assert ServiceItem.objects.get().code == "P9"


def test_two_problems_may_swap_their_names_in_one_file(types, plumbing):
    import_csv(HEADER + "P1,Plumbing,Tap,Leaking,Hostel,\nP2,Plumbing,Tap,Dripping,Hostel,\n")

    import_csv(HEADER + "P1,Plumbing,Tap,Dripping,Hostel,\nP2,Plumbing,Tap,Leaking,Hostel,\n")

    assert dict(ServiceItem.objects.values_list("code", "name")) == {"P1": "Dripping", "P2": "Leaking"}


def test_a_problem_the_file_dropped_comes_back_on_when_it_is_listed_again(api, admin_user, types, plumbing):
    both = HEADER + "P1,Plumbing,Tap,Leaking,Hostel,\nP2,Plumbing,Tap,Dripping,Hostel,\n"
    import_csv(both)
    import_csv(HEADER + "P1,Plumbing,Tap,Leaking,Hostel,\n")
    assert not ServiceItem.objects.get(code="P2").is_active

    report = import_csv(both)

    assert report["problems_updated"] == 1 and ServiceItem.objects.get(code="P2").is_active
    # One the admin turns off stays off, listed or not.
    api.force_authenticate(admin_user)
    api.patch(reverse("serviceitem-detail", args=[ServiceItem.objects.get(code="P2").pk]), {"is_active": False}, format="json")
    import_csv(HEADER + "P1,Plumbing,Tap,Leaking,Hostel,\n")
    import_csv(both)
    assert not ServiceItem.objects.get(code="P2").is_active


def test_the_catalogue_imported_before_codes_takes_every_code_and_nothing_else_changes(types, trades):
    import_csv(REAL.read_text(encoding="utf-8-sig"))
    ServiceItem.objects.update(code=None)
    before = set(ServiceItem.objects.values_list("pk", "name", "item_id", "trade_id", "is_active"))

    report = import_csv(REAL.read_text(encoding="utf-8-sig"))

    assert report == {"items_added": 0, "problems_added": 0, "problems_updated": 205, "problems_matched": 0, "dropped": 0, "retired": 0}
    assert set(ServiceItem.objects.values_list("pk", "name", "item_id", "trade_id", "is_active")) == before
    assert not ServiceItem.objects.filter(code__isnull=True).exists()


def test_a_file_with_no_rows_is_refused_and_turns_nothing_off(types, plumbing):
    import_csv(HEADER + "P1,Plumbing,Tap,Leaking,Hostel,\n")

    with pytest.raises(CatalogueError, match="The file lists no problems"):
        import_csv(HEADER)

    assert ServiceItem.objects.get().is_active


def test_a_row_shown_at_a_facility_type_not_set_up_is_refused(plumbing):
    factories.make_facility_type("hostel", "Hostel")

    with pytest.raises(CatalogueError, match="Row 2 is shown at a facility type Resolver has not set up: grounds"):
        import_csv(HEADER + "P1,Plumbing,Tap,Leaking,Grounds,\n")


def test_a_row_moving_a_problem_into_an_other_item_asks_for_a_description(types, plumbing):
    import_csv(HEADER + "P1,Plumbing,Tap,Smells,Hostel,\n")

    import_csv(HEADER + "P1,Plumbing,Other plumbing,Smells,Hostel,\n")

    assert ServiceItem.objects.get().asks_description is True


@pytest.mark.parametrize("off_first", [False, True], ids=["dropped while on", "dropped while the admin had it off"])
def test_a_problem_the_file_left_out_that_the_admin_turns_on_stays_on(api, admin_user, types, plumbing, off_first):
    both = HEADER + "P1,Plumbing,Tap,Leaking,Hostel,\nP2,Plumbing,Tap,Dripping,Hostel,\n"
    only_p1 = HEADER + "P1,Plumbing,Tap,Leaking,Hostel,\n"
    import_csv(both)
    drip = ServiceItem.objects.get(name="Dripping")
    api.force_authenticate(admin_user)
    if off_first:
        api.patch(reverse("serviceitem-detail", args=[drip.pk]), {"is_active": False}, format="json")
    import_csv(only_p1)

    api.patch(reverse("serviceitem-detail", args=[drip.pk]), {"is_active": True}, format="json")
    import_csv(only_p1)

    drip.refresh_from_db()
    assert drip.is_active


def test_editing_a_dropped_problem_without_turning_it_on_keeps_it_coming_back(api, admin_user, types, plumbing, priorities):
    both = HEADER + "P1,Plumbing,Tap,Leaking,Hostel,\nP2,Plumbing,Tap,Dripping,Hostel,\n"
    import_csv(both)
    import_csv(HEADER + "P1,Plumbing,Tap,Leaking,Hostel,\n")
    drip = ServiceItem.objects.get(name="Dripping")
    api.force_authenticate(admin_user)
    api.patch(reverse("serviceitem-detail", args=[drip.pk]), {"is_active": False, "default_priority": priorities[2].pk}, format="json")

    import_csv(both)

    drip.refresh_from_db()
    assert drip.is_active


def test_a_problem_may_take_a_name_another_gives_up_in_the_same_file(types, plumbing):
    import_csv(HEADER + "P1,Plumbing,Tap,Leaking,Hostel,\nP2,Plumbing,Tap,Dripping,Hostel,\n")

    import_csv(HEADER + "P1,Plumbing,Tap,Dripping,Hostel,\nP2,Plumbing,Tap,Dripping fast,Hostel,\n")

    assert dict(ServiceItem.objects.values_list("code", "name")) == {"P1": "Dripping", "P2": "Dripping fast"}


def test_a_field_too_large_to_read_is_refused_by_its_row(types, plumbing):
    with pytest.raises(CatalogueError, match="Row 2 cannot be read as CSV"):
        import_csv(HEADER + f"P1,Plumbing,Basin,{'x' * 140000},Hostel,\n")


def test_a_file_not_saved_as_utf8_is_refused_by_the_api_and_the_command(api, admin_user, types, plumbing, tmp_path):
    text = (HEADER + "P1,Plumbing,Caf\u00e9 sink,Leaking,Hostel,\n").encode("latin-1")
    api.force_authenticate(admin_user)

    response = api.post(reverse("catalogue-import"), {"file": SimpleUploadedFile("c.csv", text)}, format="multipart")

    assert response.status_code == 400 and "UTF-8" in str(response.json())
    path = tmp_path / "c.csv"
    path.write_bytes(text)
    with pytest.raises(CommandError, match="UTF-8"):
        call_command("import_catalogue", str(path))
    assert not ServiceItem.objects.exists()


BOTH = HEADER + "P1,Plumbing,Tap,Leaking,Hostel,\nP2,Plumbing,Tap,Dripping,Hostel,\n"
ONLY_P1 = HEADER + "P1,Plumbing,Tap,Leaking,Hostel,\n"


def test_a_problem_the_admin_turns_on_then_off_after_the_file_left_it_out_stays_off_when_listed(api, admin_user, types, plumbing):
    import_csv(BOTH)
    import_csv(ONLY_P1)
    drip = ServiceItem.objects.get(code="P2")
    api.force_authenticate(admin_user)
    url = reverse("serviceitem-detail", args=[drip.pk])
    api.patch(url, {"is_active": True}, format="json")
    api.patch(url, {"is_active": False}, format="json")

    import_csv(BOTH)

    drip.refresh_from_db()
    assert not drip.is_active


def test_a_problem_listed_again_and_then_left_out_again_is_turned_off_again(types, plumbing):
    import_csv(BOTH)
    import_csv(ONLY_P1)
    import_csv(BOTH)
    assert ServiceItem.objects.get(code="P2").is_active

    report = import_csv(ONLY_P1)

    assert report["dropped"] == 1 and not ServiceItem.objects.get(code="P2").is_active


def test_the_command_says_what_is_wrong_with_a_bad_file(types, plumbing, tmp_path):
    path = tmp_path / "c.csv"
    path.write_text("trade\n", encoding="utf-8")

    with pytest.raises(CommandError, match="column"):
        call_command("import_catalogue", str(path), stdout=io.StringIO())
