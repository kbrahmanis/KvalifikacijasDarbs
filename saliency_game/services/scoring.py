import io
import numpy as np
from PIL import Image
from ..storage import download, image_row


def load_heatmap(image_id):
    image_name = f"image_{image_id}.jpg"

    row = image_row("name", image_name, "heatmap_path")
    heatmap_bytes = download("heatmaps", row["heatmap_path"])

    # Load heatmap into NumPy
    return np.load(
        io.BytesIO(heatmap_bytes),
        allow_pickle=False
    ).astype(np.float32)


def calculate_similarity(user_image, user_image_id, threshold=0.4):
    return score_heatmap(user_image, load_heatmap(user_image_id), threshold)


def score_heatmap(user_image, heatmap, threshold=0.4):
    # Normalize heatmap to [0,1]
    heatmap = np.clip(heatmap, 0, None)

    max_value = np.max(heatmap)

    if max_value > 0:
        heatmap = heatmap / max_value

    # Resize user's selection to match heatmap dimensions
    user_image = user_image.convert("L")
    user_image = user_image.resize(
        (heatmap.shape[1], heatmap.shape[0]),
        Image.Resampling.NEAREST
    )

    # Convert selection to binary mask
    user_mask = np.array(user_image) > 127

    # Convert Grad-CAM into binary mask
    ai_mask = heatmap >= threshold

    # Calculate Dice
    intersection = np.logical_and(user_mask, ai_mask).sum()

    user_area = user_mask.sum()
    ai_area = ai_mask.sum()

    denominator = user_area + ai_area

    score = (
        2 * intersection / denominator
        if denominator > 0 else 0
    )

    return float(score * 100)
