import json

from saliency_game.config import PROJECT_ROOT
from saliency_game.storage import get_supabase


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

    response = (
        get_supabase().table("images").upsert(
            records, on_conflict="name", default_to_null=False
        ).execute()
    )
    print(f"Successfully saved {len(response.data)} records.")


if __name__ == "__main__":
    main()
