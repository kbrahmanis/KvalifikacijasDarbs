import re
from io import BytesIO

from flask import Blueprint, current_app, jsonify, send_file

from ..storage import download, image_row


assets = Blueprint("assets", __name__)
IMAGE_PATTERN = r"image_[1-9]\d*\.jpg"
OVERLAY_PATTERN = r"image_[1-9]\d*_overlay\.png"


@assets.get("/images/<path:filename>")
def original_image(filename):
    if not re.fullmatch(IMAGE_PATTERN, filename):
        return jsonify({"error": "Invalid image name"}), 400
    try:
        row = image_row("name", filename, "image_path")
        data = download("images", row["image_path"])
        return send_file(BytesIO(data), mimetype="image/jpeg")
    except FileNotFoundError:
        return jsonify({"error": "Image not found"}), 404
    except Exception:
        current_app.logger.exception("Image retrieval failed")
        return jsonify({"error": "Could not retrieve image"}), 500


@assets.get("/resnet_output/<path:filename>")
def imagenet_overlay(filename):
    if not re.fullmatch(OVERLAY_PATTERN, filename):
        return jsonify({"error": "Invalid overlay name"}), 400
    try:
        row = image_row("overlay_path", f"overlays/{filename}", "overlay_path")
        data = download("overlays", row["overlay_path"])
        return send_file(BytesIO(data), mimetype="image/png")
    except FileNotFoundError:
        return jsonify({"error": "Overlay not found"}), 404
    except Exception:
        current_app.logger.exception("Overlay retrieval failed")
        return jsonify({"error": "Could not retrieve overlay"}), 500


@assets.get("/api/predictions/<image_name>")
def imagenet_predictions(image_name):
    if not re.fullmatch(IMAGE_PATTERN, image_name):
        return jsonify({"error": "Invalid image name"}), 400
    try:
        return jsonify(image_row("name", image_name, "predictions")["predictions"])
    except FileNotFoundError:
        return jsonify({"error": "Predictions not found"}), 404
    except Exception:
        current_app.logger.exception("Prediction retrieval failed")
        return jsonify({"error": "Could not retrieve predictions"}), 500
