# Connect already uploaded COCO maps to existing image rows in Supabase.
# Run this script from the command line with the manifest from tools/generate_coco.py.
# saliency_game/storage.py reads the prediction rows that this script writes.

import argparse
import json
import re
from pathlib import Path

from saliency_game import PROJECT_ROOT, storage
from saliency_game.quiz import COCO_MAP_VERSION


MANIFEST = PROJECT_ROOT / "coco_output" / COCO_MAP_VERSION / "predictions.json"
HEATMAP_BUCKET = "heatmaps"
OVERLAY_BUCKET = "overlays"


# Find the unique Storage object for an expected filename.
# Fail when a file is missing or when multiple copies make the target ambiguous.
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


# Validate the manifest and match every predicted class to its uploaded files.
# Prepare one row per class in the same order as the manifest.
def prepare_updates(manifest, heatmaps, overlays):
    images = manifest["images"]
    if not images:
        raise ValueError("The manifest contains no images.")

    updates = {}
    for name, image in images.items():
        if not re.fullmatch(storage.IMAGE_PATTERN, name):
            raise ValueError(f"Unexpected image name: {name}")
        predictions = image["predictions"]
        class_ids = [prediction["class_id"] for prediction in predictions]
        # The generated manifest contains five predictions with integer class IDs from 0 through 79.
        if len(class_ids) != 5 or any(type(value) is not int or not 0 <= value < 80 for value in class_ids):
            raise ValueError(f"{name}: expected five COCO predictions with valid class IDs.")
        if len(set(class_ids)) != 5:
            raise ValueError(f"{name}: duplicate COCO class IDs.")

        rows = []
        for prediction in predictions:
            class_id = prediction["class_id"]
            # The generator includes the class ID in both filenames.
            stem = f"{Path(name).stem}_class_{class_id}"
            rows.append({
                "class_id": class_id,
                "category": prediction["category"],
                "confidence": prediction["confidence"],
                "map_version": prediction.get("map_version"),
                "heatmap_path": find_object(heatmaps, f"{stem}.npy", HEATMAP_BUCKET, "--heatmap-prefix"),
                "overlay_path": find_object(overlays, f"{stem}.png", OVERLAY_BUCKET, "--overlay-prefix")
            })
        updates[name] = rows
    return updates


# Check that every manifest image already has a row in Supabase.
# Report missing rows before writing any updates.
def check_image_rows(names):
    names = list(names)
    missing = sorted(set(names) - storage.find_image_names(names))
    if missing:
        raise ValueError(f"Missing image rows: {', '.join(missing)}")


# Read the import options, verify the manifest, and check its matching Storage objects.
# Only update the database when the operator passes --apply.
def main():
    parser = argparse.ArgumentParser(description="Associate uploaded COCO maps with existing image rows.")
    parser.add_argument("--manifest", type=Path, default=MANIFEST)
    parser.add_argument("--heatmap-prefix", default="heatmaps_coco", help="Folder inside the heatmaps bucket")
    parser.add_argument("--overlay-prefix", default="overlays_coco", help="Folder inside the overlays bucket")
    parser.add_argument("--apply", action="store_true", help="Replace the COCO prediction rows")
    args = parser.parse_args()

    try:
        manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
        heatmaps = storage.list_objects(HEATMAP_BUCKET, args.heatmap_prefix)
        overlays = storage.list_objects(OVERLAY_BUCKET, args.overlay_prefix)
        updates = prepare_updates(manifest, heatmaps, overlays)
        check_image_rows(updates)
    except (OSError, KeyError, ValueError) as error:
        parser.exit(1, f"Import validation failed: {error}\n")

    print(f"Validated {len(updates)} image rows and {len(updates) * 5} overlay/heatmap pairs.")
    # The default mode validates the import without changing any database rows.
    if not args.apply:
        print("Dry run complete. Add --apply to update the coco_predictions table.")
        return

    for name, predictions in updates.items():
        storage.replace_coco_predictions(name, predictions)

    print(f"Updated COCO metadata for {len(updates)} images.")


if __name__ == "__main__":
    main()
