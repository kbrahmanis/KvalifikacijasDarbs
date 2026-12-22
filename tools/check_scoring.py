# Try a saved ImageNet heatmap against local drawing masks at several cutoffs.
# Run this script from the command line. It uses saliency_game/quiz.py for data and scoring.

import argparse
from pathlib import Path

from PIL import Image

from saliency_game.quiz import load_imagenet_heatmap, score_heatmap


# Read an image ID and one or more local mask filenames from the command line.
# Load the stored heatmap once, then print the overlap scores for each mask and cutoff.
def main():
    parser = argparse.ArgumentParser(description="Try Dice scoring with an ImageNet round and local masks.")
    parser.add_argument("image_id", type=int)
    parser.add_argument("masks", nargs="+", type=Path)
    args = parser.parse_args()

    heatmap = load_imagenet_heatmap(args.image_id)
    for mask_path in args.masks:
        with Image.open(mask_path) as selection:
            print(f"\nResults for {mask_path}")
            # Start at the game's 40% cutoff and compare it with progressively stricter cutoffs.
            for threshold in (0.4, 0.5, 0.6, 0.7):
                score = score_heatmap(selection, heatmap, threshold)
                print(f"Threshold {threshold}: {score:.2f}%")


if __name__ == "__main__":
    main()
