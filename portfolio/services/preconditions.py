"""Compare the draft's original state with the current state under the owner lock."""

from rest_framework import status
from rest_framework.exceptions import APIException, ValidationError


class EditConflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = (
        "This item changed since you opened it. Your changes were not saved. "
        "Copy your edits, then refresh the page to see the latest version."
    )
    default_code = "edit_conflict"


def require_current(expected, current, *, conflict=EditConflict, detail=None):
    """Call before any writes. Each operation selects the state it can replace."""
    if expected != current:
        raise conflict(detail)


def require_update_revision(serializer, row, revision):
    # Partial DRF updates skip required fields. Never infer the revision from the current row.
    if revision is None:
        raise ValidationError({"revision": "Supply the revision you edited."})
    require_current(revision, serializer(row).data["revision"])


class DeletePreconditionRequired(APIException):
    status_code = 428
    default_detail = "Refresh the page before deleting this item."


class StaleDelete(APIException):
    status_code = 412
    default_detail = "This item changed. Refresh the page and review it before deleting."


def require_delete_revision(request, serializer, row):
    """Compare the editor's original snapshot to the row reloaded under the page lock."""
    expected = request.headers.get("If-Match")
    if expected is None:
        raise DeletePreconditionRequired()
    snapshot = serializer(row).data
    revision = snapshot["revision"]
    require_current(expected, f'"{revision}"', conflict=StaleDelete)
    # Deleting an entry can also clear the page's feature. Ordinary edits preserve it.
    if "is_featured" in snapshot:
        selection = request.query_params.get("expected_featured")
        if selection is None:
            raise DeletePreconditionRequired()
        require_current(selection, str(snapshot["is_featured"]).lower(), conflict=StaleDelete,
                        detail="This entry’s featured status changed. Refresh the page and review it before deleting.")
