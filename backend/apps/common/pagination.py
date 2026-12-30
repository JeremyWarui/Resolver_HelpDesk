"""How lists are paged: by page number unless a view says otherwise."""

from rest_framework.pagination import CursorPagination, PageNumberPagination


class DefaultPagination(PageNumberPagination):
    """Page numbers, `PAGE_SIZE` rows unless the client asks for another size with `?page_size=`."""

    page_size_query_param = "page_size"
    max_page_size = 100


class AppendOnlyFeedPagination(CursorPagination):
    """For immutable append-only feeds: ticket logs and comments.

    Cursor-paged: rows are inserted while a reader pages, and a page number
    would repeat or skip one.
    """

    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100
    ordering = ("-created_at", "-id")
