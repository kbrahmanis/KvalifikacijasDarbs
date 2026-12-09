import numpy as np
from matplotlib import colormaps
from PIL import Image


OVERLAY_OPACITY = 0.65


def resize_heatmap(heatmap, original_image):

    original_width, original_height = original_image.size

    heatmap_image = Image.fromarray(
        heatmap.astype(np.float32)
    )

    heatmap_image = heatmap_image.resize(
        (original_width, original_height),
        Image.Resampling.BILINEAR
    )

    return np.asarray(heatmap_image, dtype=np.float32)


def create_overlay(original_image, heatmap):

    # Convert original image to values between 0 and 1.
    original = np.asarray(
        original_image.convert("RGB"),
        dtype=np.float32
    ) / 255.0

    # Map heatmap values to RGB colors.
    heatmap_rgb = colormaps["jet"](heatmap)[..., :3]

    # Transparency depends on importance.
    alpha = heatmap[..., None] * OVERLAY_OPACITY

    # Blend original and colored heatmap.
    overlay = original * (1 - alpha) + heatmap_rgb * alpha

    # Convert back to a PIL image.
    overlay = (np.clip(overlay, 0, 1) * 255).astype(np.uint8)

    return Image.fromarray(overlay)
