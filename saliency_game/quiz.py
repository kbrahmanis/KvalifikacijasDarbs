"""Prepare saved heatmaps for scoring and compare them with player guesses.

storage.py fetches the saved files. routes.py calls the scoring functions,
and uploads.py shares the map version and saliency threshold.
"""

from io import BytesIO

import numpy as np
from PIL import Image

from . import storage

COCO_MAP_VERSION = "hirescam-smoothed"
COCO_MAP_VERSIONS = (COCO_MAP_VERSION, "hirescam", None)
SALIENCY_THRESHOLD = 0.4


def load_imagenet_heatmap(image_id):
    """Read the saved ImageNet heatmap for a quiz image.

    Decode the .npy file as a 32-bit floating-point array.
    """
    data = storage.download_imagenet_heatmap(image_id)
    # These files contain only numbers, so disable loading serialized Python objects.
    return np.load(BytesIO(data), allow_pickle=False).astype(np.float32)


def score_heatmap(selection, heatmap, threshold=SALIENCY_THRESHOLD):
    """Compare the player's selection with the model's salient region.

    Turn both into masks of the same size and return their Dice overlap as a
    percentage. The default cutoff keeps pixels at or above 40% of the peak.
    """
    heatmap = np.clip(heatmap, 0, None)
    # Measure each location relative to the strongest nonnegative heatmap value.
    peak = heatmap.max()
    if peak > 0:
        heatmap = heatmap / peak

    height, width = heatmap.shape
    # Nearest-neighbor resizing copies existing mask pixels without blending their edges.
    selection = selection.convert("L").resize((width, height), Image.Resampling.NEAREST)
    # Grayscale values above the 8-bit midpoint count as selected.
    player_mask = np.asarray(selection) > 127
    model_mask = heatmap >= threshold
    # Dice is twice the shared area divided by the combined size of both marked areas.
    overlap = np.logical_and(player_mask, model_mask).sum()
    combined_area = player_mask.sum() + model_mask.sum()
    if combined_area == 0:
        return 0.0
    return float(2 * overlap / combined_area * 100)


def score_guess(selection, image_id, class_id, version):
    """Score a quiz guess using its saved ImageNet or COCO heatmap.

    COCO maps are resized to the drawing dimensions before scoring.
    """
    if class_id is None:
        heatmap = load_imagenet_heatmap(image_id)
    else:
        data = storage.download_coco_file(
            image_id, class_id, version, "coco_heatmap_paths", "heatmaps"
        )
        heatmap = np.load(BytesIO(data), allow_pickle=False)
        # Bilinear resizing blends nearby heatmap values as it expands the small COCO grid.
        heatmap = Image.fromarray(heatmap).resize(selection.size, Image.Resampling.BILINEAR)
    return score_heatmap(selection, np.asarray(heatmap))
