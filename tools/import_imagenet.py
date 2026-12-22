# Register ImageNet predictions and uploaded file paths in the Supabase images table.
# Run this script from the command line after generating the manifest with generate_imagenet.py
# and uploading the files. saliency_game/storage.py reads the resulting rows.

import json

from saliency_game import PROJECT_ROOT
from saliency_game.storage import upsert_images


# Read the ImageNet predictions manifest and build one record per image.
# Insert new records or update existing rows using the unique name column.
def main():
    manifest = PROJECT_ROOT / "resnet_output" / "predictions.json"
    predictions = json.loads(manifest.read_text(encoding="utf-8"))
    records = []
    for name, image_predictions in predictions.items():
        stem = name.removesuffix(".jpg")
        records.append({
            "name": name,
            "image_path": f"images/{name}",
            "heatmap_path": f"heatmaps/{stem}_heatmap.npy",
            "overlay_path": f"overlays/{stem}_overlay.png",
            "predictions": image_predictions
        })

    rows = upsert_images(records)
    print(f"Successfully saved {len(rows)} records.")


if __name__ == "__main__":
    main()
