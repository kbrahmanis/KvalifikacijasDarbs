"""Process uploaded photos and run the selected model for a practice round.

__init__.py registers the upload endpoint, shared.js calls it, and
UploadAnalyzer uses models.py for predictions and heatmaps.
"""

import base64
from io import BytesIO
from pathlib import Path
from threading import Lock

from flask import Blueprint, Request, current_app, jsonify, request
from PIL import Image, ImageOps

from .quiz import COCO_MAP_VERSION, SALIENCY_THRESHOLD
from .responses import api_error

uploads = Blueprint("uploads", __name__)
UPLOAD_PATH = "/api/analyze-image"
# Limit the whole request to 10 MiB and the decoded image to 12 megapixels.
# Fit the photo inside a 640-pixel square for the practice preview and overlay.
UPLOAD_MAX_BYTES = 10 * 1024 * 1024
UPLOAD_MAX_PIXELS = 12_000_000
UPLOAD_MAX_SIDE = 640


class UploadRequest(Request):
    """Keep practice photo uploads in memory during parsing."""

    def _get_file_stream(
        self, total_content_length, content_type, filename=None, content_length=None
    ):
        """Return a memory buffer for the analysis endpoint.

        For other requests, use Flask's normal upload stream.
        """
        if self.path == UPLOAD_PATH and self.method == "POST":
            return BytesIO()
        return super()._get_file_stream(total_content_length, content_type, filename, content_length)


class UploadAnalyzer:
    """Manage the models used to analyze uploaded photos."""

    def __init__(self, checkpoint):
        """Store the COCO checkpoint path and prepare an empty model cache.

        Use a shared lock when loading or running the cached models.
        """
        self.checkpoint = Path(checkpoint)
        self.models = {}
        self.lock = Lock()

    def analyze(self, image, model):
        """Run the selected model on a prepared photo.

        Load models on first use and return the overlay, predictions, and
        numerical heatmap used for browser scoring.
        """
        # Import the model module only when needed so Flask can start without loading PyTorch.
        from .models import HEATMAP_EPSILON, CocoClassifier, ImageNetClassifier, resize_heatmap

        # Reuse the loaded models and run one inference at a time.
        with self.lock:
            if model not in self.models:
                self.models[model] = (
                    CocoClassifier(self.checkpoint) if model == "coco" else ImageNetClassifier()
                )
            classifier = self.models[model]
            if model == "resnet":
                return classifier.analyze(image)
            predictions, maps = classifier.analyze(image, map_count=1)

        heatmap, overlay = maps[0]
        # Match the ImageNet scoring grid and restore the peak after resizing.
        scoring_size = ImageNetClassifier.input_size
        heatmap = resize_heatmap(heatmap, (scoring_size, scoring_size))
        normalized_heatmap = heatmap / max(heatmap.max(), HEATMAP_EPSILON)
        return overlay, predictions, normalized_heatmap


def prepare_upload_image(source):
    """Apply the saved orientation and prepare an RGB preview.

    Place transparent pixels over white and fit the preview within the upload
    size limit while keeping the photo's proportions.
    """
    oriented = ImageOps.exif_transpose(source)
    if "A" in oriented.getbands() or "transparency" in oriented.info:
        transparent = oriented.convert("RGBA")
        image = Image.new("RGB", oriented.size, "white")
        image.paste(transparent, mask=transparent.getchannel("A"))
    else:
        image = oriented.convert("RGB")

    image.thumbnail((UPLOAD_MAX_SIDE, UPLOAD_MAX_SIDE), Image.Resampling.LANCZOS)
    return image


def png_data_url(image):
    """Encode a Pillow image as a PNG data URL in memory.

    The browser can use the resulting string as an image source.
    """
    with BytesIO() as output:
        image.save(output, format="PNG")
        encoded = base64.b64encode(output.getvalue()).decode("ascii")
    return "data:image/png;base64," + encoded


@uploads.errorhandler(413)
def oversized_upload(_error):
    """Return a JSON message when an upload exceeds the request size limit.

    The browser can display this message using the same code as other errors.
    """
    return api_error(
        "Augšupielāde pārsniedz atļauto izmēru.",
        "Upload exceeds the request size limit.",
        413,
    )


@uploads.post(UPLOAD_PATH)
def analyze_image_upload():
    """Validate an uploaded JPEG or PNG and analyze it for a practice round.

    Send the preview, overlay, predictions, and scoring mask back as JSON.
    """
    # Set the limit before accessing request.files, which starts parsing the request.
    request.max_content_length = UPLOAD_MAX_BYTES
    upload = request.files.get("image")
    if upload is None:
        return api_error("Izvēlies augšupielādējamo attēlu.", "Choose an image to upload.", 400)
    model = request.form.get("model", "resnet")
    if model not in ("resnet", "coco"):
        return api_error("Izvēlies ImageNet vai COCO modeli.", "Choose the ImageNet or COCO model.", 400)

    try:
        with Image.open(upload.stream) as source:
            if source.format not in ("JPEG", "PNG"):
                return api_error(
                    "Augšupielādē attēlu JPEG vai PNG formātā.",
                    "Upload a JPEG or PNG image.",
                    415,
                )
            if source.width * source.height > UPLOAD_MAX_PIXELS:
                return api_error(
                    "Attēla izšķirtspēja pārsniedz 12 megapikseļus.",
                    "The image exceeds 12 megapixels.",
                    413,
                )

            image = prepare_upload_image(source)
    except Image.DecompressionBombError:
        return api_error(
            "Attēla izšķirtspēja pārsniedz 12 megapikseļus.",
            "The image exceeds 12 megapixels.",
            413,
        )
    except (OSError, ValueError, SyntaxError):
        return api_error(
            "Neizdevās nolasīt augšupielādēto attēlu.",
            "Could not read the uploaded image.",
            400,
        )

    try:
        analyzer = current_app.extensions["upload_analyzer"]
        overlay, predictions, heatmap = analyzer.analyze(image, model)
        return jsonify({
            "original": png_data_url(image),
            "overlay": png_data_url(overlay),
            "width": overlay.width,
            "height": overlay.height,
            "model": model,
            "map_version": COCO_MAP_VERSION if model == "coco" else None,
            "predictions": predictions,
            "saliencyMask": (heatmap >= SALIENCY_THRESHOLD).astype(int).tolist()
        })
    except FileNotFoundError:
        current_app.logger.exception("Model files unavailable for image analysis")
        return api_error(
            "Izvēlētā modeļa apmācītie parametri pašlaik nav pieejami.",
            "The selected model's weights are currently unavailable.",
            503,
        )
    except Exception:
        current_app.logger.exception("Uploaded image analysis failed")
        return api_error("Neizdevās analizēt attēlu.", "Could not analyze the image.", 500)
