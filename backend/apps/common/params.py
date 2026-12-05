"""Reading query params."""


def is_an_id(raw):
    """Plain ASCII digits, short enough to be a primary key. `str.isdigit()` alone also passes "²"."""
    return isinstance(raw, str) and raw.isascii() and raw.isdigit() and len(raw) <= 9
