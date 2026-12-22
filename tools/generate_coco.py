# Build precomputed COCO heatmaps, overlays, and predictions for the stored quiz photos.
# Run this script from the command line. It uses saliency_game/models.py for inference and
# storage.py for Supabase. tools/import_coco.py reads the resulting prediction manifest.

import argparse
import json
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

from saliency_game import PROJECT_ROOT, storage
from saliency_game.models import CocoClassifier
from saliency_game.quiz import COCO_MAP_VERSION


OUTPUT_DIR = PROJECT_ROOT / "coco_output" / COCO_MAP_VERSION


# Collect the quiz filenames and their storage paths from the images table.
# Return them in numeric filename order.
def load_image_paths():
    paths = storage.list_image_paths()
    if not paths:
        raise ValueError("No photos found in the Supabase images table.")
    # Sort by the number in the filename.
    # Numeric sorting keeps image_2 before image_10.
    return sorted(paths, key=lambda photo: int(Path(photo[0]).stem.removeprefix("image_")))


# Read one JPEG from Supabase and return it as a Pillow image.
# Apply the saved camera orientation and convert it to RGB before inference.
def download_image(path):
    data = storage.download("images", path)
    with Image.open(BytesIO(data)) as source:
        return ImageOps.exif_transpose(source).convert("RGB")


# Load the COCO model once and run it on each stored quiz image.
# Write one numerical map and colored overlay per predicted class, plus a JSON manifest.
def main():
    parser = argparse.ArgumentParser(description="Generate COCO saliency maps for the Supabase photos.")
    parser.add_argument("--checkpoint", type=Path, required=True)
    args = parser.parse_args()

    classifier = CocoClassifier(args.checkpoint)
    paths = load_image_paths()
    output = {"model": classifier.model_name, "saliency_method": "Smoothed HiResCAM", "images": {}}
    class_maps = OUTPUT_DIR / "class_maps"
    class_maps.mkdir(parents=True, exist_ok=True)

    for name, path in paths:
        image = download_image(path)
        predictions, maps = classifier.analyze(image)
        # Pair each prediction with its own map and use its class ID in both filenames.
        for prediction, (heatmap, overlay) in zip(predictions, maps):
            file_stem = f"{Path(name).stem}_class_{prediction['class_id']}"
            np.save(class_maps / f"{file_stem}.npy", heatmap, allow_pickle=False)
            overlay.save(class_maps / f"{file_stem}.png")
            prediction["map_version"] = COCO_MAP_VERSION
        output["images"][name] = {
            "predictions": predictions
        }
        print(f"{name}: {predictions[0]['category']}", flush=True)

    manifest = OUTPUT_DIR / "predictions.json"
    temporary_manifest = manifest.with_suffix(".tmp")
    temporary_manifest.write_text(json.dumps(output, indent=2) + "\n", encoding="utf-8")
    # Replace the final manifest only after the new JSON has been written completely.
    temporary_manifest.replace(manifest)
    print(f"Saved class-specific overlays and predictions for {len(paths)} photos.")


if __name__ == "__main__":
    main()
