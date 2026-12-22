"""Run the pretrained ImageNet and COCO models and turn their gradients into heatmaps.

uploads.py uses the classifiers for practice rounds. The generators in tools/
use them to build the precomputed quiz files.
"""

import json
from urllib.request import urlopen

import numpy as np
import timm
import torch
from PIL import Image
from timm.layers.ml_decoder import MLDecoder
from timm.models.tresnet import checkpoint_filter_fn

# Use a CUDA GPU if PyTorch detects one. The same models also run on the CPU.
DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")
LABELS_URL = (
    "https://raw.githubusercontent.com/anishathalye/"
    "imagenet-simple-labels/master/imagenet-simple-labels.json"
)
TOP_PREDICTIONS = 5
MAX_OVERLAY_OPACITY = 0.65
HEATMAP_EPSILON = 1e-8


def image_tensor(image, size, resampling):
    """Resize the full photo to the model's square input size.

    Return RGB values from 0 to 1 in PyTorch's (color, height, width) order.
    """
    resized = image.convert("RGB").resize((size, size), resampling)
    pixels = torch.from_numpy(np.array(resized)).float() / 255
    return pixels.permute(2, 0, 1)


def resize_heatmap(heatmap, size):
    """Resize the numerical heatmap to the target width and height.

    Keep the values as floats so interpolation preserves smooth transitions.
    """
    resized = Image.fromarray(heatmap.astype(np.float32)).resize(size, Image.Resampling.BILINEAR)
    return np.asarray(resized, dtype=np.float32)


def create_jet_palette():
    """Build the overlay's lookup table of 256 RGB colors.

    Interpolate Matplotlib's Jet control points. Each pair of lists gives the
    heatmap levels and corresponding intensity for one color channel.
    """
    levels = np.linspace(0, 1, 256)
    red = np.interp(levels, [0, 0.35, 0.66, 0.89, 1], [0, 0, 1, 1, 0.5])
    green = np.interp(levels, [0, 0.125, 0.375, 0.64, 0.91, 1], [0, 0, 1, 1, 0, 0])
    blue = np.interp(levels, [0, 0.11, 0.34, 0.65, 1], [0.5, 1, 1, 0, 0])
    return np.column_stack((red, green, blue))


JET_PALETTE = create_jet_palette()


def create_overlay(image, heatmap):
    """Resize and blend the heatmap over the full photo.

    Give stronger heatmap values more opacity so the photo remains visible.
    """
    heatmap = resize_heatmap(heatmap, image.size)
    pixels = np.asarray(image.convert("RGB"), dtype=np.float32) / 255
    palette_size = len(JET_PALETTE)
    # Clip the indices so strength 1.0 uses the last color.
    palette_indices = (heatmap * palette_size).astype(int).clip(0, palette_size - 1)
    colors = JET_PALETTE[palette_indices]
    # Add a final dimension so one opacity value applies to all three color channels.
    opacity = heatmap[..., None] * MAX_OVERLAY_OPACITY
    blended = pixels * (1 - opacity) + colors * opacity
    return Image.fromarray((blended.clip(0, 1) * 255).astype(np.uint8))


def feature_scores(model, batch):
    """Return the final spatial features and class scores for one photo.

    Start tracking gradients at the final features. Both heatmap methods need
    the path from those features through the classifier head.
    """
    with torch.no_grad():
        features = model.forward_features(batch)
    features.requires_grad_()
    return features, model.forward_head(features)[0]


class ImageNetClassifier:
    """Run ResNet-50 with ImageNet labels and produce a Grad-CAM map."""

    input_size = 224

    def __init__(self):
        """Load pretrained ResNet-50 in evaluation mode.

        Load ImageNet labels in the same order as the model's output scores.
        """
        self.model = timm.create_model("resnet50", pretrained=True).eval().to(DEVICE)
        with urlopen(LABELS_URL, timeout=30) as response:
            self.labels = json.load(response)

    @torch.enable_grad()
    def analyze(self, image):
        """Run ResNet-50 and build Grad-CAM for its highest-scoring class.

        Return the overlay, the top five predictions, and the numerical heatmap.
        The decorator enables gradients while the model stays in evaluation mode.
        """
        pixels = image_tensor(image, self.input_size, Image.Resampling.BILINEAR)
        # Use the RGB mean and standard deviation expected by the pretrained weights.
        # The 3 by 1 by 1 shape applies one value to every pixel of each color channel.
        mean = torch.tensor([0.485, 0.456, 0.406]).reshape(3, 1, 1)
        std = torch.tensor([0.229, 0.224, 0.225]).reshape(3, 1, 1)
        # unsqueeze(0) adds the batch dimension for one photo.
        batch = ((pixels - mean) / std).unsqueeze(0).to(DEVICE)

        features, logits = feature_scores(self.model, batch)
        class_index = logits.argmax()
        # autograd.grad returns a tuple. The trailing comma takes the one gradient tensor,
        # which measures how the chosen class score changes with the final features.
        gradient, = torch.autograd.grad(logits[class_index], features)

        # Grad-CAM gives each feature channel one weight by averaging its gradient.
        weights = gradient.mean(dim=(2, 3), keepdim=True)
        heatmap = (features.detach() * weights).sum(dim=1, keepdim=True).relu()
        # Grow the small spatial map to the model's 224-pixel grid before normalizing it.
        heatmap = torch.nn.functional.interpolate(
            heatmap, size=(self.input_size, self.input_size), mode="bilinear", align_corners=False
        )[0, 0]
        heatmap = heatmap - heatmap.min()
        # Subtracting the minimum above sets the map's lowest point to zero.
        # The tiny term keeps division safe if all heatmap values are identical.
        heatmap = (heatmap / (heatmap.max() + HEATMAP_EPSILON)).cpu().numpy()

        # Softmax converts the ImageNet class scores into probabilities across all the classes.
        probabilities = logits.detach().softmax(dim=0)
        scores, indices = probabilities.topk(TOP_PREDICTIONS)
        predictions = [
            {"category": self.labels[index], "confidence": round(score * 100, 2)}
            for index, score in zip(indices.tolist(), scores.tolist())
        ]
        return create_overlay(image, heatmap), predictions, heatmap


class CocoDecoder(MLDecoder):
    """Translate the spatial features into one score per COCO class."""

    def forward(self, features):
        """Run the COCO decoder over the final spatial features.

        Use its learned queries and pooling weights to produce one score per class.
        """
        # Flatten the last two dimensions so each image becomes a sequence of feature locations.
        # The attention layer compares the learned queries with that sequence.
        memory = self.embed_standart(features.flatten(2).transpose(1, 2)).relu()
        queries = self.query_embed.weight.unsqueeze(1).expand(-1, features.shape[0], -1)
        # This checkpoint uses a single cross-attention layer.
        decoded = self.decoder.layers[0](queries, memory.transpose(0, 1)).transpose(0, 1)
        # Apply the learned pooling weights to the decoded features and sum their contributions.
        # Flatten the grouped scores and keep the number of classes defined by the checkpoint.
        scores = (decoded.unsqueeze(-1) * self.duplicate_pooling).sum(dim=2)
        return scores.flatten(1)[:, :self.num_classes] + self.duplicate_pooling_bias


def smooth_heatmap(heatmap):
    """Lightly blur the small COCO heatmap and scale it by its peak.

    Apply a 1-2-1 weighted average horizontally and vertically. Repeat the
    edge pixels so the averaging keeps the heatmap's original size.
    """
    padded = np.pad(heatmap, ((0, 0), (1, 1)), mode="edge")
    horizontal = (padded[:, :-2] + 2 * padded[:, 1:-1] + padded[:, 2:]) / 4
    padded = np.pad(horizontal, ((1, 1), (0, 0)), mode="edge")
    smoothed = (padded[:-2] + 2 * padded[1:-1] + padded[2:]) / 4
    return smoothed / max(smoothed.max(), HEATMAP_EPSILON)


class CocoClassifier:
    """Run the COCO-trained TResNet model and produce class-specific HiResCAM maps."""

    model_name = "TResNet-v2-L + ML-Decoder (MS-COCO, 448 px)"
    # Match the 448 by 448 input size of the COCO checkpoint.
    input_size = 448

    def __init__(self, checkpoint_path):
        """Load the TResNet-v2-L weights and the COCO label names.

        Adapt the checkpoint keys to the decoder layout used by this project.
        """
        # Load the checkpoint tensors on the CPU first, then move the assembled model to DEVICE.
        checkpoint = torch.load(checkpoint_path, map_location="cpu", weights_only=True)
        self.labels = checkpoint["idx_to_class"]

        model = timm.create_model("tresnet_v2_l", pretrained=False, num_classes=len(self.labels))
        model.head = CocoDecoder(len(self.labels), initial_num_features=model.num_features)
        weights = checkpoint_filter_fn(checkpoint["model"], model)

        # Move the names used by the checkpoint into the current decoder layout.
        for name in (
            "embed_standart.weight", "embed_standart.bias", "query_embed.weight",
            "duplicate_pooling", "duplicate_pooling_bias"
        ):
            weights[f"head.{name}"] = weights.pop(f"head.decoder.{name}")
        model.load_state_dict(weights)
        self.model = model.eval().to(DEVICE)

    @torch.enable_grad()
    def analyze(self, image, map_count=TOP_PREDICTIONS):
        """Return the top COCO predictions and their requested heatmaps.

        The maps are returned as (heatmap, overlay) pairs in prediction order.
        Offline generation uses five pairs, and uploads request the first pair.
        """
        pixels = image_tensor(image, self.input_size, Image.Resampling.BICUBIC)
        features, logits = feature_scores(self.model, pixels.unsqueeze(0).to(DEVICE))

        # Sigmoid gives each class its own probability because several objects can appear together.
        top_logits, indices = logits.detach().topk(TOP_PREDICTIONS)
        class_indices = indices.tolist()
        predictions = [
            {"class_id": index, "category": self.labels[index], "confidence": round(score * 100, 2)}
            for index, score in zip(class_indices, top_logits.sigmoid().tolist())
        ]

        maps = []
        targets = class_indices[:map_count]
        for rank, index in enumerate(targets):
            # Keep the gradient graph until the last target so all requested maps can reuse one forward pass.
            gradient, = torch.autograd.grad(
                logits[index], features, retain_graph=rank + 1 < len(targets)
            )
            # HiResCAM multiplies features and gradients at each position before summing channels.
            # ReLU keeps the positive contributions to the selected class.
            heatmap = (features.detach() * gradient).sum(dim=1)[0].relu()
            heatmap = heatmap - heatmap.min()
            heatmap = smooth_heatmap(heatmap.cpu().numpy())
            maps.append((heatmap, create_overlay(image, heatmap)))
        return predictions, maps
