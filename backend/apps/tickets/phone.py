"""Kenyan phone numbers: what counts as one, and how it is stored.

A mobile is 9 digits after +254, beginning 7 or 1; a landline 8 or 9, beginning 2 to 6.
Both are stored as `+254712345678`.
"""

import re

COUNTRY_CODE = "254"

# Length is what separates them: a mobile is exactly 9, a landline 8 or 9.
VALID_LENGTHS = {"7": (9,), "1": (9,)} | {d: (8, 9) for d in "23456"}

INVALID_MESSAGE = (
    "Enter a Kenyan phone number the technician can dial — "
    "e.g. 0712 345 678 or +254 712 345 678."
)


class InvalidPhoneNumber(ValueError):
    """Raised for anything that is not a dialable Kenyan number."""

    def __init__(self, message=INVALID_MESSAGE):
        super().__init__(message)


def normalise_phone(value):
    """`value` as +254 and its digits, or "" when blank. Raises InvalidPhoneNumber for anything else."""
    if not (value or "").strip():
        return ""

    digits = re.sub(r"\D", "", value)
    # 0712…, +254 712…, 254712… and +254 (0) 712… all mean the same digits.
    digits = digits.removeprefix(COUNTRY_CODE).lstrip("0")

    if len(digits) not in VALID_LENGTHS.get(digits[:1], ()):
        raise InvalidPhoneNumber()

    return f"+{COUNTRY_CODE}{digits}"
