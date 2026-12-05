"""The breakdown dimensions each role may ask /analytics/ for."""

_SUPERVISOR = ("trade", "facility", "technician")

# role -> the dimensions it may ask for. The admin reads on-time work by
# priority on SLA Rules; a technician reads their own work by issue.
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
