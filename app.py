from flask import (
    Flask,
    Request,
    request,
    jsonify,
    send_from_directory,
    send_file
)

from script.calculateScore import calculate_similarity
from script.coco_rounds import (
    COCO_MAP_VERSION, COCO_MAP_VERSIONS, download_coco_overlay,
    load_coco_predictions, score_coco_selection
)
from supabase_client import supabase

from PIL import Image, ImageOps
from io import BytesIO
from pathlib import Path
from werkzeug.exceptions import RequestEntityTooLarge

import base64
import binascii
import os
import re
from threading import Lock

import numpy as np

UPLOAD_MAX_BYTES = 10 * 1024 * 1024
UPLOAD_MAX_PIXELS = 12_000_000
UPLOAD_PATH = "/api/analyze-image"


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


app = Flask(__name__)
app.request_class = UploadRequest
app.config["COCO_CHECKPOINT_PATH"] = os.environ.get(
    "COCO_CHECKPOINT_PATH",
    str(Path(app.root_path) / "models" / "tresnet_l_COCO__448_90_0.pth")
)

gradcam_lock = Lock()
gradcam_resources = None
coco_classifier = None


def analyze_uploaded_image(image):
    global gradcam_resources

    from script.resNet50script import analyze_image, load_labels, load_model

    with gradcam_lock:
        if gradcam_resources is None:
            gradcam_resources = (load_model(), load_labels())

        model, labels = gradcam_resources
        return analyze_image(image, model, labels)


def analyze_coco_upload(image):
    global coco_classifier

    from script.coco_classifier import CocoClassifier

    with gradcam_lock:
        if coco_classifier is None:
            checkpoint = Path(app.config["COCO_CHECKPOINT_PATH"])
            coco_classifier = CocoClassifier(checkpoint)
        predictions, maps = coco_classifier.analyze(image, map_count=1)

    heatmap, overlay = maps[0]
    heatmap = np.asarray(
        Image.fromarray(heatmap).resize((224, 224), Image.Resampling.BILINEAR)
    )
    return overlay, predictions, heatmap / max(heatmap.max(), 1e-8)


@app.route(UPLOAD_PATH, methods=["POST"])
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

    except RequestEntityTooLarge:
        return jsonify({"error": "Upload exceeds the request size limit."}), 413
    except Image.DecompressionBombError:
        return jsonify({"error": "Image exceeds 12 megapixels."}), 413
    except (OSError, ValueError, SyntaxError):
        return jsonify({"error": "Could not read the uploaded image."}), 400

    try:
        if model_name == "coco":
            overlay, predictions, heatmap = analyze_coco_upload(image)
        else:
            overlay, predictions, heatmap = analyze_uploaded_image(image)
        with BytesIO() as output:
            overlay.save(output, format="PNG")
            encoded_overlay = base64.b64encode(output.getvalue()).decode("ascii")

        return jsonify({
            "overlay": f"data:image/png;base64,{encoded_overlay}",
            "width": overlay.width,
            "height": overlay.height,
            "model": model_name,
            "map_version": COCO_MAP_VERSION if model_name == "coco" else None,
            "predictions": predictions,
            "saliencyMask": (heatmap >= 0.4).astype(int).tolist()
        })
    except FileNotFoundError:
        app.logger.exception("Model files unavailable for image analysis")
        return jsonify({"error": "The selected model's weights are unavailable."}), 503
    except Exception:
        app.logger.exception("Uploaded image analysis failed")
        return jsonify({"error": "Could not analyze the image."}), 500


# ==============================
# Similarity calculation
# ==============================

@app.route("/api/compare", methods=["POST"])
def compare():
    try:
        # Get JSON sent by JavaScript
        data = request.get_json()

        if not isinstance(data, dict):
            return jsonify({"error": "Invalid JSON"}), 400

        mask_data = data.get("mask")
        user_image_id = data.get("id")
        class_id = data.get("class_id")
        map_version = data.get("map_version")

        # Validate received data
        if not isinstance(mask_data, str):
            return jsonify({"error": "Missing mask"}), 400

        if type(user_image_id) is not int or user_image_id < 1:
            return jsonify({"error": "Invalid image ID"}), 400
        if "class_id" in data and (type(class_id) is not int or not 0 <= class_id < 80):
            return jsonify({"error": "Invalid COCO class ID"}), 400
        if map_version is not None and (class_id is None or map_version not in COCO_MAP_VERSIONS):
            return jsonify({"error": "Invalid COCO map version"}), 400

        # Validate Base64 prefix
        prefix = "data:image/png;base64,"

        if not mask_data.startswith(prefix):
            return jsonify({"error": "Invalid image format"}), 400

        encoded_image = mask_data[len(prefix):]

        # Convert Base64 string into image bytes
        image_bytes = base64.b64decode(
            encoded_image,
            validate=True
        )

        # Open image using PIL
        user_image = Image.open(BytesIO(image_bytes))
        user_image.load()

    except (ValueError, binascii.Error, OSError):
        return jsonify({
            "error": "Could not process selection"
        }), 400

    try:
        if class_id is None:
            score = calculate_similarity(user_image, user_image_id)
        else:
            score = score_coco_selection(user_image, user_image_id, class_id, map_version)

        return jsonify({
            "score": round(score, 2)
        })

    except FileNotFoundError:
        return jsonify({"error": "Heatmap not found"}), 404
    except Exception:
        app.logger.exception("Similarity calculation failed")

        return jsonify({
            "error": "Could not calculate similarity"
        }), 500


# ==============================
# Main page
# ==============================

@app.route("/api/coco/predictions")
def coco_predictions():
    try:
        catalog = load_coco_predictions()
        if catalog:
            return jsonify(catalog)
    except Exception:
        app.logger.exception("COCO predictions could not be loaded from Supabase")
    return jsonify({"error": "COCO rounds are unavailable"}), 503


@app.route("/coco_output/<int:image_id>/<int:class_id>.png")
@app.route("/coco_output/<version>/<int:image_id>/<int:class_id>.png")
def coco_overlay(image_id, class_id, version=None):
    if version not in COCO_MAP_VERSIONS:
        return jsonify({"error": "Heatmap not found"}), 404
    try:
        data = download_coco_overlay(image_id, class_id, version)
        return send_file(BytesIO(data), mimetype="image/png")
    except FileNotFoundError:
        return jsonify({"error": "This COCO heatmap version is unavailable"}), 404
    except Exception:
        app.logger.exception("COCO overlay could not be downloaded from Supabase")
        return jsonify({"error": "Could not load COCO heatmap"}), 502


@app.route("/")
def index():
    return send_from_directory(".", "index.HTML")


# ==============================
# Original images
# ==============================

@app.route("/images/<path:filename>")
def images(filename):

    if not re.fullmatch(r"image_[1-9]\d*\.jpg", filename):
        return jsonify({"error": "Invalid image name"}), 400

    try:
        response = (
            supabase.table("images")
            .select("image_path")
            .eq("name", filename)
            .execute()
        )

        if not response.data:
            return jsonify({"error": "Image not found"}), 404

        image_path = response.data[0]["image_path"]

        image_bytes = (
            supabase.storage
            .from_("images")
            .download(image_path)
        )

        return send_file(
            BytesIO(image_bytes),
            mimetype="image/jpeg"
        )

    except Exception:
        app.logger.exception("Image retrieval failed")

        return jsonify({
            "error": "Could not retrieve image"
        }), 500


# ==============================
# Heatmap overlays
# ==============================

@app.route("/resnet_output/<path:filename>")
def outputs(filename):

    if not re.fullmatch(r"image_[1-9]\d*_overlay\.png", filename):
        return jsonify({"error": "Invalid overlay name"}), 400

    try:
        response = (
            supabase.table("images")
            .select("overlay_path")
            .eq("overlay_path", f"overlays/{filename}")
            .execute()
        )

        if not response.data:
            return jsonify({"error": "Overlay not found"}), 404

        overlay_path = response.data[0]["overlay_path"]

        overlay_bytes = (
            supabase.storage
            .from_("overlays")
            .download(overlay_path)
        )

        return send_file(
            BytesIO(overlay_bytes),
            mimetype="image/png"
        )

    except Exception:
        app.logger.exception("Overlay retrieval failed")

        return jsonify({
            "error": "Could not retrieve overlay"
        }), 500


# ==============================
# Image predictions
# ==============================

@app.route("/api/predictions/<image_name>", methods=["GET"])
def get_image_predictions(image_name):

    if not re.fullmatch(r"image_[1-9]\d*\.jpg", image_name):
        return jsonify({"error": "Invalid image name"}), 400

    try:
        response = (
            supabase.table("images")
            .select("predictions")
            .eq("name", image_name)
            .execute()
        )

        if not response.data:
            return jsonify({"error": "Predictions not found"}), 404

        return jsonify(response.data[0]["predictions"])

    except Exception:
        app.logger.exception("Prediction retrieval failed")

        return jsonify({
            "error": "Could not retrieve predictions"
        }), 500


# ==============================
# Start application
# ==============================

if __name__ == "__main__":
    app.run(debug=True)
