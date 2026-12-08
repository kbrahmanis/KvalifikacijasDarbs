"""Use the TResNet-L 448 px MS-COCO checkpoint from the ML-Decoder model zoo."""

import numpy as np
import timm
import torch
from PIL import Image
from timm.layers.ml_decoder import MLDecoder
from timm.models.tresnet import checkpoint_filter_fn
from torchvision.transforms.functional import pil_to_tensor

from script.resNet50script import create_overlay, resize_heatmap


def smooth_heatmap(heatmap):
    # One 3x3 Gaussian blur on the native feature grid.
    padded = np.pad(heatmap, ((0, 0), (1, 1)), mode="edge")
    horizontal = (padded[:, :-2] + 2 * padded[:, 1:-1] + padded[:, 2:]) / 4
    padded = np.pad(horizontal, ((1, 1), (0, 0)), mode="edge")
    smoothed = (padded[:-2] + 2 * padded[1:-1] + padded[2:]) / 4
    return smoothed / max(smoothed.max(), 1e-8)


class CocoDecoder(MLDecoder):
    def forward(self, features):
        memory = self.embed_standart(features.flatten(2).transpose(1, 2)).relu()
        queries = self.query_embed.weight.unsqueeze(1).expand(-1, features.shape[0], -1)
        # This checkpoint has one cross-attention layer and does not use self-attention.
        decoded = self.decoder.layers[0](queries, memory.transpose(0, 1)).transpose(0, 1)
        scores = torch.einsum("bgd,gdk->bgk", decoded, self.duplicate_pooling)
        return scores.flatten(1)[:, :self.num_classes] + self.duplicate_pooling_bias


class CocoClassifier:
    model_name = "TResNet-v2-L + ML-Decoder (MS-COCO, 448 px)"
    input_size = 448

    def __init__(self, checkpoint_path):
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        checkpoint = torch.load(checkpoint_path, map_location="cpu", weights_only=True)
        labels = checkpoint["idx_to_class"]
        self.labels = [labels[index] for index in range(len(labels))]

        model = timm.create_model("tresnet_v2_l", pretrained=False, num_classes=len(labels))
        model.head = CocoDecoder(len(labels), initial_num_features=model.num_features)

        weights = checkpoint_filter_fn(checkpoint["model"], model)
        # The original checkpoint nests these parameters under head.decoder.
        for name in (
            "embed_standart.weight", "embed_standart.bias", "query_embed.weight",
            "duplicate_pooling", "duplicate_pooling_bias"
        ):
            weights[f"head.{name}"] = weights.pop(f"head.decoder.{name}")
        model.load_state_dict(weights)
        self.model = model.eval().to(self.device)

    def analyze(self, image, map_count=5):
        resized = image.resize((self.input_size, self.input_size), Image.Resampling.BICUBIC)
        batch = pil_to_tensor(resized).unsqueeze(0).to(self.device, dtype=torch.float32) / 255

        with torch.no_grad():
            features = self.model.forward_features(batch)

        # Only the gradient at the last spatial feature map is needed.
        features.requires_grad_()
        logits = self.model.forward_head(features)[0]
        top_logits, top_indices = logits.detach().topk(5)
        class_indices = top_indices.tolist()
        predictions = [
            {
                "class_id": index,
                "category": self.labels[index],
                "confidence": round(logit.sigmoid().item() * 100, 2)
            }
            for index, logit in zip(class_indices, top_logits)
        ]
        maps = []
        targets = class_indices[:map_count]
        for rank, index in enumerate(targets):
            gradient, = torch.autograd.grad(
                logits[index], features, retain_graph=rank + 1 < len(targets)
            )
            # HiResCAM preserves the gradient at each location in the feature grid.
            heatmap = (features.detach() * gradient).sum(dim=1)[0].relu()
            heatmap = heatmap - heatmap.min()
            heatmap = smooth_heatmap(heatmap.cpu().numpy())
            overlay = create_overlay(image, resize_heatmap(heatmap, image))
            maps.append((heatmap, overlay))
        return predictions, maps
