"""
What is wrong with an account that can still sign in.

An account can be valid enough to save and still not work: one with no home
campus cannot raise a ticket, and a technician holding no trade matches no
ticket. The Users page lists these.
"""

# code: (what is wrong, what it does to them)
PROBLEMS = {
    "no_home_campus": ("No home campus", "A ticket they raise has no campus to route to."),
    "technician_without_trade": ("Technician with no trade", "They match no tickets, so their queue stays empty."),
}


def problems(user, role, trades_held):
    """The problem codes for one account, in PROBLEMS order."""
    found = []
    if user.campus_id is None:
        found.append("no_home_campus")
    if role == "technician" and not trades_held:
        found.append("technician_without_trade")
    return found
