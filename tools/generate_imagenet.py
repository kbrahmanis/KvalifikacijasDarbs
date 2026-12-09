import argparse
import json
from pathlib import Path

import numpy as np
import torch
from PIL import Image

from saliency_game.config import PROJECT_ROOT
from saliency_game.models.overlays import create_overlay, resize_heatmap
from saliency_game.models.resnet import (
    DEVICE, generate_gradcam, get_predictions, load_labels, load_model,
    prepare_image, register_gradcam_hook
)


IMAGE_DIR = PROJECT_ROOT / "images"
OUTPUT_DIR = PROJECT_ROOT / "resnet_output"


def load_images(image_paths):
    images = []
    tensors = []

    for path in image_paths:
        # Load image directly from local storage
        with Image.open(path) as img:
            image = img.convert("RGB")

        # Store original image
        images.append(image)

        # Apply ResNet50 preprocessing
        tensors.append(prepare_image(image))

    # Combine processed images into a batch
    batch = torch.stack(tensors).to(DEVICE)

    return images, batch


def save_results(images, heatmaps, probabilities, labels):

    all_predictions = {}

    for i, original_image in enumerate(images):

        image_number = i + 1
        image_name = f"image_{image_number}.jpg"

        # Restore heatmap to ORIGINAL image dimensions.
        heatmap = resize_heatmap(
            heatmaps[i],
            original_image
        )

        # Save numerical heatmap.
        np.save(
            OUTPUT_DIR / f"image_{image_number}_heatmap.npy",
            heatmap
        )

        # Create and save the overlay.
        overlay_image = create_overlay(original_image, heatmap)

        overlay_image.save(
            OUTPUT_DIR / f"image_{image_number}_overlay.png"
        )

        # Print classification results.
        all_predictions[image_name] = get_predictions(
            probabilities[i],
            labels
        )

        print(
            f"Image {image_number} saved: "
            f"{original_image.width}x{original_image.height}"
        )

    with open(
        OUTPUT_DIR / "predictions.json",
        "w",
        encoding="utf-8"
    ) as file:
        json.dump(
            all_predictions,
            file,
            indent=4,
            ensure_ascii=False
        )

    print("All predictions saved successfully!")


def main():
    parser = argparse.ArgumentParser(description="Generate ImageNet Grad-CAM maps for local photos.")
    parser.add_argument("--input-dir", type=Path, default=IMAGE_DIR)
    args = parser.parse_args()

    image_paths = sorted(
        args.input_dir.glob("image_*.jpg"),
        key=lambda path: int(path.stem.split("_")[-1])
    )
    if not image_paths:
        parser.error(f"No numbered images found in {args.input_dir}.")
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    print(f"Using {DEVICE} for inference")

    # Load the AI model and labels.
    print("Loading model...")
    model = load_model()
    labels = load_labels()

    # Register the Grad-CAM hook.
    saved, hook = register_gradcam_hook(model)

    try:
        # Download images and prepare the input batch.
        print("Preparing images...")
        images, batch = load_images(image_paths)

        # Run inference and generate Grad-CAM heatmaps.
        print("Generating Grad-CAM heatmaps...")
        probabilities, heatmaps = generate_gradcam(
            model,
            batch,
            saved
        )

        print("Heatmap batch shape:", heatmaps.shape)

        # Save overlays and numerical heatmaps.
        print("Saving results...")
        save_results(
            images,
            heatmaps,
            probabilities,
            labels,
        )

    finally:
        # Always remove the hook when finished.
        hook.remove()

    print("\nAll Grad-CAM files saved successfully!")


if __name__ == "__main__":
    main()
