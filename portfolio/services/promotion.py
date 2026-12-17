from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.exceptions import APIException, ValidationError

from portfolio.models import ContentEntry
from portfolio.serializers.content_entry import ContentEntrySerializer
from portfolio.services.content_entries import ENTRY_PAGE_KINDS
from portfolio.services.ownership import locked_page
from portfolio.services.preconditions import require_current


class FeatureConflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "The featured entry changed. Refresh the page to see the current selection before trying again."
    default_code = "feature_conflict"


def select_feature(*, page_id, item_id, expected_item_id, target_revision):
    """Change the selection only while both the selection and the proposed entry are current."""
    with locked_page(page_id) as page:
        if page.kind not in ENTRY_PAGE_KINDS:
            raise ValidationError({"page_id": "This page does not support entry promotion."})
        featured = page.entries.filter(is_featured=True)
        require_current(expected_item_id, featured.values_list("public_id", flat=True).first(), conflict=FeatureConflict)

        entry = None
        if item_id is not None:
            entry = get_object_or_404(ContentEntry, page=page, collection="entries", public_id=item_id)
            if entry.asset_id is None:
                raise ValidationError({"item_id": "Add an image before featuring this entry."})
            if target_revision is None:
                raise ValidationError({"target_revision": "Supply the revision of the entry to feature."})
            require_current(target_revision, ContentEntrySerializer(entry).data["revision"], conflict=FeatureConflict,
                            detail="This entry changed. Refresh the page and review it before featuring it.")
        featured.update(is_featured=False)
        if entry is not None:
            entry.is_featured = True
            entry.save(update_fields=("is_featured",))
        return {"page_id": page.public_id, "item_id": item_id}
