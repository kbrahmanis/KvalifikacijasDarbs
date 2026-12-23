# Register original photos and ImageNet results in Supabase.
# Run this script from the command line after generating the manifest with generate_imagenet.py
# and uploading the files. saliency_game/storage.py reads the resulting rows.

import json

from saliency_game import PROJECT_ROOT
from saliency_game.storage import save_imagenet_results


# Read the ImageNet predictions manifest and build one record per image.
# Use the image name to update both the original photo and its model result.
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

    save_imagenet_results(records)
    print(f"Successfully saved ImageNet results for {len(records)} images.")


if __name__ == "__main__":
    main()
