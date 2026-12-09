from pathlib import Path
from threading import Lock

import numpy as np
from PIL import Image


class UploadAnalyzer:
    def __init__(self, checkpoint):
        self.checkpoint = Path(checkpoint)
        self.lock = Lock()
        self.imagenet_model = None
        self.imagenet_labels = None
        self.coco_model = None

    def analyze(self, image, model):
        # Serialize model loading and inference to limit concurrent memory use.
        with self.lock:
            if model == "coco":
                return self.analyze_coco(image)
            return self.analyze_imagenet(image)

    def analyze_imagenet(self, image):
        from ..models.resnet import analyze_image, load_labels, load_model

        if self.imagenet_model is None:
            self.imagenet_model, self.imagenet_labels = load_model(), load_labels()
        return analyze_image(image, self.imagenet_model, self.imagenet_labels)

    def analyze_coco(self, image):
        from ..models.coco import CocoClassifier

        if self.coco_model is None:
            self.coco_model = CocoClassifier(self.checkpoint)
        predictions, maps = self.coco_model.analyze(image, map_count=1)
        heatmap, overlay = maps[0]
        heatmap = np.asarray(
            Image.fromarray(heatmap).resize((224, 224), Image.Resampling.BILINEAR)
        )
        return overlay, predictions, heatmap / max(heatmap.max(), 1e-8)
