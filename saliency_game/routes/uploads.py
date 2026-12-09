import base64
from io import BytesIO

from flask import Blueprint, Request, current_app, jsonify, request
from PIL import Image, ImageOps
from werkzeug.exceptions import RequestEntityTooLarge

from ..services.coco_rounds import COCO_MAP_VERSION


uploads = Blueprint("uploads", __name__)
UPLOAD_PATH = "/api/analyze-image"
UPLOAD_MAX_BYTES = 10 * 1024 * 1024
UPLOAD_MAX_PIXELS = 12_000_000
UPLOAD_MAX_SIDE = 640


class UploadRequest(Request):
    @property
    def max_content_length(self):
        if self.path == UPLOAD_PATH and self.method == "POST":
            return UPLOAD_MAX_BYTES

        return super().max_content_length

    def _get_file_stream(
        self, total_content_length, content_type, filename=None, content_length=None
    ):
        if self.path == UPLOAD_PATH and self.method == "POST":
            return BytesIO()

        return super()._get_file_stream(
            total_content_length, content_type, filename, content_length
        )


def png_data_url(image):
    with BytesIO() as output:
        image.save(output, format="PNG")
        return "data:image/png;base64," + base64.b64encode(output.getvalue()).decode("ascii")


@uploads.route(UPLOAD_PATH, methods=["POST"])
def analyze_image_upload():
    try:
        upload = request.files.get("image")
        if upload is None:
            return jsonify({"error": "Choose an image to upload."}), 400
        model_name = request.form.get("model", "resnet")
        if model_name not in ("resnet", "coco"):
            return jsonify({"error": "Choose ImageNet or COCO."}), 400

        with Image.open(upload.stream) as source:
            if source.format not in ("JPEG", "PNG"):
                return jsonify({"error": "Upload a JPEG or PNG image."}), 415

            if source.width * source.height > UPLOAD_MAX_PIXELS:
                return jsonify({"error": "Image exceeds 12 megapixels."}), 413

            image = ImageOps.exif_transpose(source)
            if "A" in image.getbands() or "transparency" in image.info:
                transparent = image.convert("RGBA")
                image = Image.new("RGB", image.size, "white")
                image.paste(transparent, mask=transparent.getchannel("A"))
            else:
                image = image.convert("RGB")
            image.thumbnail((UPLOAD_MAX_SIDE, UPLOAD_MAX_SIDE), Image.Resampling.LANCZOS)

    except RequestEntityTooLarge:
        return jsonify({"error": "Upload exceeds the request size limit."}), 413
    except Image.DecompressionBombError:
        return jsonify({"error": "Image exceeds 12 megapixels."}), 413
    except (OSError, ValueError, SyntaxError):
        return jsonify({"error": "Could not read the uploaded image."}), 400

    try:
        analyzer = current_app.extensions["upload_analyzer"]
        overlay, predictions, heatmap = analyzer.analyze(image, model_name)

        return jsonify({
            "original": png_data_url(image),
            "overlay": png_data_url(overlay),
            "width": overlay.width,
            "height": overlay.height,
            "model": model_name,
            "map_version": COCO_MAP_VERSION if model_name == "coco" else None,
            "predictions": predictions,
            "saliencyMask": (heatmap >= 0.4).astype(int).tolist()
        })
    except FileNotFoundError:
        current_app.logger.exception("Model files unavailable for image analysis")
        return jsonify({"error": "The selected model's weights are unavailable."}), 503
    except Exception:
        current_app.logger.exception("Uploaded image analysis failed")
        return jsonify({"error": "Could not analyze the image."}), 500
