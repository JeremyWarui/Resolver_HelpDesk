"""
The only place a role changes what analytics does.

The figures are identical for everyone; what varies is the dimensions the
breakdown may be drawn on. What a role's list omits is what it cannot be shown
about other people.
"""

_SUPERVISOR = ("trade", "facility", "technician")

# role -> the dimensions it may ask for. A requester's own tickets go by status.
ROLE_GROUP_BY = {
    "admin": _SUPERVISOR,
    "manager": _SUPERVISOR,
    "hod": _SUPERVISOR,
    "hos": _SUPERVISOR,
    "technician": ("status", "trade"),
    "user": ("status",),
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
