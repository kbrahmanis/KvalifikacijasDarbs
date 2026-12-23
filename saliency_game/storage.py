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


def _first_row(query):
    """Return the first row for a lookup.

    Raise FileNotFoundError when no row matches so the routes can return a 404.
    """
    rows = query.limit(1).execute().data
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


def download_original_image(filename):
    """Find an original photo by its quiz filename and download its JPEG."""
    row = _first_row(get_supabase().table("images").select("image_path").eq("name", filename))
    return download("images", row["image_path"])


def _imagenet_result(filename, field):
    """Read an ImageNet result field by joining its image ID to the quiz filename."""
    return _first_row(
        get_supabase().table("imagenet_results")
        .select(f"{field},images!inner(name)")
        .eq("images.name", filename)
    )[field]


def load_imagenet_predictions(filename):
    """Return the saved ImageNet predictions in their original order."""
    return _imagenet_result(filename, "predictions")


def download_imagenet_overlay(filename):
    """Download the ImageNet overlay registered at the expected Storage path."""
    row = _first_row(
        get_supabase().table("imagenet_results")
        .select("overlay_path")
        .eq("overlay_path", f"overlays/{filename}")
    )
    return download("overlays", row["overlay_path"])


def download_imagenet_heatmap(image_id):
    """Download the ImageNet heatmap for the image number used by the game."""
    path = _imagenet_result(f"image_{image_id}.jpg", "heatmap_path")
    return download("heatmaps", path)


def load_coco_predictions():
    """Build the playable COCO catalog from saved predictions.

    Join to the original filenames and group rows by quiz image number.
    Read in rank order so the browser still shows the top prediction first.
    """
    catalog = {}
    offset = 0
    while True:
        # Supabase includes the last index of a range.
        last_index = offset + PAGE_SIZE - 1
        rows = (
            get_supabase().table("coco_predictions")
            .select("class_id,category,confidence,map_version,images!inner(name)")
            .order("image_id")
            .order("rank")
            .range(offset, last_index)
            .execute().data
        )
        for prediction in rows:
            filename = prediction.pop("images")["name"]
            match = re.fullmatch(IMAGE_PATTERN, filename)
            if match:
                if prediction["map_version"] is None:
                    # Older rounds use URLs without a version segment.
                    prediction.pop("map_version")
                catalog.setdefault(int(match.group(1)), []).append(prediction)
        if len(rows) < PAGE_SIZE:
            return catalog
        offset += PAGE_SIZE


def download_coco_file(image_id, class_id, version, column, bucket):
    """Find and download the heatmap or overlay for one COCO prediction.

    The prediction row contains both file paths. The number in the URL is
    part of the original filename, which can differ from its database ID.
    """
    query = (
        get_supabase().table("coco_predictions")
        .select(f"{column},images!inner(name)")
        .eq("images.name", f"image_{image_id}.jpg")
        .eq("class_id", class_id)
    )
    if version is None:
        query = query.is_("map_version", "null")
    else:
        query = query.eq("map_version", version)
    return download(bucket, _first_row(query)[column])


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


def save_imagenet_results(records):
    """Write the photos and their ImageNet results as one batch."""
    get_supabase().rpc("save_imagenet_results", {"p_images": records}).execute()


def replace_coco_predictions(name, predictions):
    """Replace all five predictions for one image in a single database operation."""
    get_supabase().rpc(
        "replace_coco_predictions", {"p_image_name": name, "p_predictions": predictions}
    ).execute()


def list_game_sessions(player_id):
    """Return the guest's finished-session summaries, newest first."""
    summaries = []
    offset = 0
    while True:
        rows = (
            get_supabase().table("game_sessions")
            .select("id,mode,finished_at,rounds(score)")
            .eq("player_id", player_id)
            .order("finished_at", desc=True)
            .order("id", desc=True)
            .range(offset, offset + PAGE_SIZE - 1)
            .execute().data
        )
        for row in rows:
            scores = [item["score"] for item in row["rounds"]]
            summaries.append({
                "id": row["id"],
                "mode": row["mode"],
                "finishedAt": row["finished_at"],
                "roundCount": len(scores),
                "averageScore": sum(scores) / len(scores),
            })
        if len(rows) < PAGE_SIZE:
            return summaries
        offset += PAGE_SIZE


def load_game_rounds(player_id, session_id):
    """Load one owned session and return the round shape used by the Results tab."""
    saved = _first_row(
        get_supabase().table("game_sessions")
        .select("rounds(round_number,score,selection_png,class_id,category,map_version,images(name))")
        .eq("player_id", player_id)
        .eq("id", session_id)
    )
    rounds = []
    for row in sorted(saved["rounds"], key=lambda item: item["round_number"]):
        image_number = re.fullmatch(IMAGE_PATTERN, row["images"]["name"])
        target = None
        if row["class_id"] is not None:
            target = {key: row[key] for key in ("class_id", "category", "map_version")}
        rounds.append({
            "imageId": int(image_number.group(1)),
            "score": row["score"],
            "selection": row["selection_png"],
            "target": target,
        })
    return rounds


def save_game_session(player_id, completed):
    """Save the guest, session and round rows in one PostgreSQL transaction."""
    get_supabase().rpc("save_game_session", {
        "p_player_id": player_id,
        "p_session_id": completed["id"],
        "p_mode": completed["mode"],
        "p_finished_at": completed["finished_at"],
        "p_rounds": completed["rounds"],
    }).execute()
