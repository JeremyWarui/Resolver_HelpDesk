"""The tables `seed` draws demo data from agree with the code that declares each vocabulary."""

from apps.common.management.commands import seed
from apps.facilities.models import FACILITY_TYPES
from apps.sla.models import PRIORITY_LEVELS
from apps.tickets.constants import ALL_STATUSES, PENDING_REASON_CODES


def test_the_demo_tables_cover_exactly_what_the_code_declares():
    # A status, hold reason or facility type left out of these is never seeded.
    statuses = {code for _, weights in seed.STATUS_BY_AGE for code in weights}
    assert statuses == set(ALL_STATUSES)
    assert set(seed.PENDING_NOTES) == set(PENDING_REASON_CODES)
    assert set(seed.LOCATION_DETAILS) == set(FACILITY_TYPES)
    # A name is an account, so no technician's name serves two posts.
    posts = sum(len(trade_codes) for trade_codes in seed.TRADE_STAFFING.values())
    assert posts <= len(seed.TECHNICIAN_NAMES)


def test_every_priority_level_is_in_the_order_the_api_requires():
    # The orderings `sla.serializers.ORDERED_PAIRS` refuses over the API.
    for name, _rank, response, resolution, hos_after, hod_after in PRIORITY_LEVELS:
        assert response <= resolution, name
        assert hos_after <= hod_after, name
