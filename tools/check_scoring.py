import argparse
from pathlib import Path

from PIL import Image

from saliency_game.services.scoring import load_heatmap, score_heatmap


def main():
    parser = argparse.ArgumentParser(description="Try Dice scoring with an ImageNet round and local masks.")
    parser.add_argument("image_id", type=int)
    parser.add_argument("masks", nargs="+", type=Path)
    args = parser.parse_args()

    heatmap = load_heatmap(args.image_id)
    for mask_path in args.masks:
        with Image.open(mask_path) as selection:
            print(f"\nResults for {mask_path}")
            for threshold in (0.4, 0.5, 0.6, 0.7):
                score = score_heatmap(selection, heatmap, threshold)
                print(f"Threshold {threshold}: {score:.2f}%")


if __name__ == "__main__":
    main()
