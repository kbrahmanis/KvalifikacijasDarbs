# Build ResNet-50 predictions, Grad-CAM maps, and overlays for local quiz photos.
# Run this script from the command line. It uses saliency_game/models.py, and
# tools/import_imagenet.py reads the resulting prediction manifest.

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image

from saliency_game import PROJECT_ROOT
from saliency_game.models import ImageNetClassifier, resize_heatmap

IMAGE_DIR = PROJECT_ROOT / "images"
OUTPUT_DIR = PROJECT_ROOT / "resnet_output"


# Load the ImageNet classifier and analyze each numbered photo in the input folder.
# Save its numerical heatmap and colored overlay, then write the predictions to one manifest.
def main():
    parser = argparse.ArgumentParser(description="Generate ImageNet Grad-CAM maps for local photos.")
    parser.add_argument("--input-dir", type=Path, default=IMAGE_DIR)
    args = parser.parse_args()
    photos = sorted(
        args.input_dir.glob("image_*.jpg"),
        # Extract the number at the end of the filename stem.
        # Sort by that number so image_2 comes before image_10.
        key=lambda path: int(path.stem.split("_")[-1])
    )
    if not photos:
        parser.error(f"No numbered images found in {args.input_dir}.")

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    classifier = ImageNetClassifier()
    all_predictions = {}
    # Number the outputs in the order the photos were processed. The output filenames start at 1.
    for number, path in enumerate(photos, start=1):
        with Image.open(path) as source:
            photo = source.convert("RGB")
        overlay, predictions, heatmap = classifier.analyze(photo)
        name = f"image_{number}"
        # Store the floating-point heatmap at the original photo size for quiz scoring.
        np.save(OUTPUT_DIR / f"{name}_heatmap.npy", resize_heatmap(heatmap, photo.size))
        overlay.save(OUTPUT_DIR / f"{name}_overlay.png")
        all_predictions[f"{name}.jpg"] = predictions
        print(f"{name} saved at {photo.width}x{photo.height}")

    manifest = OUTPUT_DIR / "predictions.json"
    manifest.write_text(json.dumps(all_predictions, indent=4, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
