import re
from io import BytesIO

import numpy as np
from PIL import Image
from ..storage import download, get_supabase, image_row
from .scoring import score_heatmap


COCO_MAP_VERSION = "hirescam-smoothed"
COCO_MAP_VERSIONS = (COCO_MAP_VERSION, "hirescam", None)
PAGE_SIZE = 100


def load_coco_predictions():
    catalog = {}
    offset = 0
    while True:
        rows = (
            get_supabase().table("images").select("name,coco_predictions")
            .not_.is_("coco_predictions", "null")
            .order("id").range(offset, offset + PAGE_SIZE - 1).execute().data
        )
        for row in rows:
            match = re.fullmatch(r"image_([1-9]\d*)\.jpg", row["name"])
            if match:
                catalog[int(match[1])] = row["coco_predictions"]
        if len(rows) < PAGE_SIZE:
            return catalog
        offset += PAGE_SIZE


def download_coco_file(image_id, class_id, version, column, bucket):
    row = image_row("name", f"image_{image_id}.jpg", f"coco_predictions,{column}")
    if row[column] is None:
        raise FileNotFoundError

    predictions = row["coco_predictions"]
    paths = row[column]
    for prediction, path in zip(predictions, paths):
        if prediction["class_id"] == class_id and prediction.get("map_version") == version:
            return download(bucket, path)
    raise FileNotFoundError


def download_coco_overlay(image_id, class_id, version):
    return download_coco_file(image_id, class_id, version, "coco_overlay_paths", "overlays")


def score_coco_selection(selection, image_id, class_id, version=None):
    data = download_coco_file(image_id, class_id, version, "coco_heatmap_paths", "heatmaps")
    heatmap = np.load(BytesIO(data), allow_pickle=False)
    heatmap = Image.fromarray(heatmap).resize(selection.size, Image.Resampling.BILINEAR)
    return score_heatmap(selection, np.asarray(heatmap))
