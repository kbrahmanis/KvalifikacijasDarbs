import argparse
import json
import re
from pathlib import Path, PurePosixPath

from saliency_game.config import PROJECT_ROOT
from saliency_game.services.coco_rounds import COCO_MAP_VERSION
from saliency_game.storage import get_supabase


MANIFEST = PROJECT_ROOT / "coco_output" / COCO_MAP_VERSION / "predictions.json"
HEATMAP_BUCKET = "heatmaps"
OVERLAY_BUCKET = "overlays"
PAGE_SIZE = 100


def list_objects(bucket_name, prefix):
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
                if item["id"] is None:
                    folders.append(path)
                else:
                    paths_by_name.setdefault(item["name"], []).append(path)
            if len(items) < PAGE_SIZE:
                break
            offset += PAGE_SIZE
    return paths_by_name


def find_object(paths, filename, bucket, prefix_option):
    matches = paths.get(filename, [])
    if not matches:
        raise ValueError(f"{bucket}: missing {filename}")
    if len(matches) > 1:
        raise ValueError(
            f"{bucket}: multiple copies of {filename}; set {prefix_option} "
            f"to the folder for this manifest."
        )
    return matches[0]


def prepare_updates(manifest, heatmaps, overlays):
    images = manifest["images"]
    if not images:
        raise ValueError("The manifest contains no images.")

    updates = {}
    for name, image in images.items():
        if not re.fullmatch(r"image_[1-9]\d*\.jpg", name):
            raise ValueError(f"Unexpected image name: {name}")
        predictions = image["predictions"]
        class_ids = [prediction["class_id"] for prediction in predictions]
        if len(class_ids) != 5 or any(type(value) is not int or not 0 <= value < 80 for value in class_ids):
            raise ValueError(f"{name}: expected five COCO predictions with valid class IDs.")
        if len(set(class_ids)) != 5:
            raise ValueError(f"{name}: duplicate COCO class IDs.")

        stems = [f"{Path(name).stem}_class_{class_id}" for class_id in class_ids]
        updates[name] = {
            "coco_heatmap_paths": [
                find_object(heatmaps, f"{stem}.npy", HEATMAP_BUCKET, "--heatmap-prefix")
                for stem in stems
            ],
            "coco_overlay_paths": [
                find_object(overlays, f"{stem}.png", OVERLAY_BUCKET, "--overlay-prefix")
                for stem in stems
            ],
            "coco_predictions": predictions
        }
    return updates


def check_image_rows(names):
    names = list(names)
    found = set()
    for offset in range(0, len(names), PAGE_SIZE):
        response = (
            get_supabase().table("images").select("name")
            .in_("name", names[offset:offset + PAGE_SIZE]).execute()
        )
        found.update(row["name"] for row in response.data)
    missing = sorted(set(names) - found)
    if missing:
        raise ValueError(f"Missing image rows: {', '.join(missing)}")


def main():
    parser = argparse.ArgumentParser(description="Associate uploaded COCO maps with existing image rows.")
    parser.add_argument("--manifest", type=Path, default=MANIFEST)
    parser.add_argument("--heatmap-prefix", default="heatmaps_coco", help="Folder inside the heatmaps bucket")
    parser.add_argument("--overlay-prefix", default="overlays_coco", help="Folder inside the overlays bucket")
    parser.add_argument("--apply", action="store_true", help="Write the three COCO columns")
    args = parser.parse_args()

    try:
        manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
        heatmaps = list_objects(HEATMAP_BUCKET, args.heatmap_prefix)
        overlays = list_objects(OVERLAY_BUCKET, args.overlay_prefix)
        updates = prepare_updates(manifest, heatmaps, overlays)
        check_image_rows(updates)
    except (OSError, KeyError, ValueError) as error:
        parser.exit(1, f"Import validation failed: {error}\n")

    print(f"Validated {len(updates)} image rows and {len(updates) * 5} overlay/heatmap pairs.")
    if not args.apply:
        print("Dry run complete. Add --apply to update the images table.")
        return

    for name, fields in updates.items():
        response = get_supabase().table("images").update(fields).eq("name", name).execute()
        if len(response.data) != 1:
            raise RuntimeError(f"Could not update {name}. Run again to finish the import.")

    print(f"Updated COCO metadata for {len(updates)} images.")


if __name__ == "__main__":
    main()
