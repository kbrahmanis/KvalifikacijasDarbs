import argparse
import json
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

from saliency_game.config import PROJECT_ROOT
from saliency_game.models.coco import CocoClassifier
from saliency_game.services.coco_rounds import COCO_MAP_VERSION
from saliency_game.storage import download, get_supabase


OUTPUT_DIR = PROJECT_ROOT / "coco_output" / COCO_MAP_VERSION


def load_image_paths():
    paths = []
    page_size = 100
    offset = 0
    while True:
        rows = (
            get_supabase().table("images")
            .select("name,image_path")
            .order("name")
            .range(offset, offset + page_size - 1)
            .execute()
            .data
        )
        paths.extend((row["name"], row["image_path"]) for row in rows)
        if len(rows) < page_size:
            break
        offset += page_size

    if not paths:
        raise ValueError("No photos found in the Supabase images table.")
    return sorted(paths, key=lambda photo: int(Path(photo[0]).stem.removeprefix("image_")))


def download_image(path):
    data = download("images", path)
    with Image.open(BytesIO(data)) as source:
        return ImageOps.exif_transpose(source).convert("RGB")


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
    temporary_manifest.replace(manifest)
    print(f"Saved class-specific overlays and predictions for {len(paths)} photos.")


if __name__ == "__main__":
    main()
