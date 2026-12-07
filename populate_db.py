import os
import json
from pathlib import Path
from dotenv import load_dotenv
from supabase import create_client

# 1. Initialize Supabase connection
BASE_DIR = Path(__file__).resolve().parent

load_dotenv(BASE_DIR / ".env")

url = os.environ["SUPABASE_URL"]
key = os.environ["SUPABASE_SECRET_KEY"]

supabase = create_client(url, key)

# 2. Load predictions from JSON file
predictions_path = BASE_DIR / "resnet_output" / "predictions.json"

with open(predictions_path, "r", encoding="utf-8") as file:
    predictions = json.load(file)

# 3. Prepare database records
records = []

for i in range(1, 51):

    image_name = f"image_{i}.jpg"

    record = {
        "name": image_name,
        "image_path": f"images/{image_name}",
        "heatmap_path": f"heatmaps/image_{i}_heatmap.npy",
        "overlay_path": f"overlays/image_{i}_overlay.png",
        "predictions": predictions[image_name]
    }

    records.append(record)

# 4. Insert all records into Supabase
response = (
    supabase.table("images")
    .upsert(
        records,
        on_conflict="name",
        default_to_null=False
    )
    .execute()
)

# 5. Display results
print(f"Successfully saved {len(response.data)} records.")