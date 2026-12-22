"""Read and update quiz data in Supabase.

Routes and scoring use the read functions. The tools use this module to
inspect uploaded files and publish metadata.
"""

import os
import re
from functools import cache
from pathlib import PurePosixPath

from storage3.exceptions import StorageApiError
from supabase import create_client

IMAGE_PATTERN = r"image_([1-9]\d*)\.jpg"
PAGE_SIZE = 100


@cache
def get_supabase():
    """Create the Supabase client from the server's environment.

    Cache the client for later calls in the same process.
    """
    return create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SECRET_KEY"])


def image_row(column, value, fields):
    """Return the requested fields from the first matching images row.

    Raise FileNotFoundError when no row matches so the routes can return a 404.
    """
    rows = (
        get_supabase().table("images")
        .select(fields)
        .eq(column, value)
        .limit(1)
        .execute().data
    )
    if not rows:
        raise FileNotFoundError
    return rows[0]


def download(bucket, object_path):
    """Read a Supabase Storage object as bytes.

    Translate a Storage 404 into FileNotFoundError, like a missing image row.
    """
    try:
        return get_supabase().storage.from_(bucket).download(object_path)
    except StorageApiError as error:
        if str(error.status) == "404":
            raise FileNotFoundError from error
        raise


def load_coco_predictions():
    """Build the playable COCO catalog from saved predictions.

    Read rows in pages and use the number in each image filename as its key.
    """
    catalog = {}
    offset = 0
    while True:
        # Supabase includes the last index of a range.
        last_index = offset + PAGE_SIZE - 1
        rows = (
            get_supabase().table("images")
            .select("name,coco_predictions")
            .not_.is_("coco_predictions", "null")
            .order("id")
            .range(offset, last_index)
            .execute().data
        )
        for row in rows:
            match = re.fullmatch(IMAGE_PATTERN, row["name"])
            if match:
                catalog[int(match.group(1))] = row["coco_predictions"]
        if len(rows) < PAGE_SIZE:
            return catalog
        offset += PAGE_SIZE


def download_coco_file(image_id, class_id, version, column, bucket):
    """Find and download the heatmap or overlay for one COCO prediction.

    Match the class ID and map version against the predictions in the image row.
    """
    row = image_row("name", f"image_{image_id}.jpg", f"coco_predictions,{column}")
    predictions = row["coco_predictions"] or []
    paths = row[column] or []
    # Each stored file path sits at the same index as its prediction.
    for prediction, path in zip(predictions, paths):
        if prediction["class_id"] == class_id and prediction.get("map_version") == version:
            return download(bucket, path)
    raise FileNotFoundError


def download_imagenet_heatmap(image_id):
    """Read the stored ImageNet heatmap as bytes.

    Look up its object path by quiz image number.
    """
    row = image_row("name", f"image_{image_id}.jpg", "heatmap_path")
    return download("heatmaps", row["heatmap_path"])


def has_images():
    """Check whether the images table has any rows.

    Read at most one name for the connection diagnostic.
    """
    rows = get_supabase().table("images").select("name").limit(1).execute().data
    return bool(rows)


def list_image_paths():
    """Return the stored image names and their object paths.

    Read the rows in pages ordered by name for the COCO generator.
    """
    paths = []
    offset = 0
    while True:
        rows = (
            get_supabase().table("images")
            .select("name,image_path")
            .order("name")
            .range(offset, offset + PAGE_SIZE - 1)
            .execute().data
        )
        paths.extend((row["name"], row["image_path"]) for row in rows)
        if len(rows) < PAGE_SIZE:
            return paths
        offset += PAGE_SIZE


def list_objects(bucket_name, prefix):
    """List objects under a Storage prefix and its subfolders.

    Group their full paths by filename so duplicates can be detected
    """
    bucket = get_supabase().storage.from_(bucket_name)
    paths_by_name = {}
    folders = [prefix.strip("/")]
    while folders:
        folder = folders.pop()
        offset = 0
        while True:
            items = bucket.list(folder, {
                "limit": PAGE_SIZE,
                "offset": offset,
                "sortBy": {"column": "name", "order": "asc"}
            })
            for item in items:
                path = (PurePosixPath(folder) / item["name"]).as_posix()
                # The Storage listing uses a missing ID for a folder.
                if item["id"] is None:
                    folders.append(path)
                else:
                    paths_by_name.setdefault(item["name"], []).append(path)
            if len(items) < PAGE_SIZE:
                break
            offset += PAGE_SIZE
    return paths_by_name


def find_image_names(names):
    """Return the set of requested names that exist in the images table.

    Query names in batches so the importer can check for missing rows.
    """
    found = set()
    for offset in range(0, len(names), PAGE_SIZE):
        batch = names[offset:offset + PAGE_SIZE]
        rows = (
            get_supabase().table("images")
            .select("name")
            .in_("name", batch)
            .execute().data
        )
        found.update(row["name"] for row in rows)
    return found


def upsert_images(records):
    """Insert or update image metadata and return the rows Supabase reports.

    Use the unique image name as the conflict key and preserve database defaults
    for missing fields on insert.
    """
    return (
        get_supabase().table("images")
        .upsert(records, on_conflict="name", default_to_null=False)
        .execute().data
    )


def update_image(name, fields):
    """Update an image row by name.

    Return the rows Supabase reports so the importer can check the write count.
    """
    return get_supabase().table("images").update(fields).eq("name", name).execute().data
