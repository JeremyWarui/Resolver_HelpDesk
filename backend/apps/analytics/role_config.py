"""The breakdown dimensions each role may ask /analytics/ for."""

_SUPERVISOR = ("trade", "facility")

# role -> the dimensions it may ask for. The desk roles read the facility
# register by facility and trade; the admin reads on-time work by priority on
# SLA Rules; a technician reads their own work by issue. A technician's load
# is `active` on /technicians/.
ROLE_GROUP_BY = {
    "admin": _SUPERVISOR + ("priority",),
    "manager": _SUPERVISOR,
    "hod": _SUPERVISOR,
    "hos": _SUPERVISOR,
    "technician": ("service_item",),
}


def resolve_group_by(role, requested) -> list:
    """The dimensions asked for, if the role may have every one; otherwise none.

    Fails closed: an unknown role may have nothing, and a request with one
    disallowed or repeated dimension gets no breakdown at all rather than half
    of what it asked for.
    """
    allowed = ROLE_GROUP_BY.get(role, ())
    asked = [name for name in (requested or "").split(",") if name]
    if 1 <= len(set(asked)) == len(asked) <= 2 and all(n in allowed for n in asked):
        return asked
    return []
