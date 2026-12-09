import base64
import binascii
from io import BytesIO

from flask import Blueprint, current_app, jsonify, request, send_file
from PIL import Image

from ..services.coco_rounds import (
    COCO_MAP_VERSIONS, download_coco_overlay, load_coco_predictions, score_coco_selection
)
from ..services.scoring import calculate_similarity


rounds = Blueprint("rounds", __name__)


@rounds.route("/api/compare", methods=["POST"])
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
        current_app.logger.exception("Similarity calculation failed")

        return jsonify({
            "error": "Could not calculate similarity"
        }), 500


@rounds.route("/api/coco/predictions")
def coco_predictions():
    try:
        catalog = load_coco_predictions()
        if catalog:
            return jsonify(catalog)
    except Exception:
        current_app.logger.exception("COCO predictions could not be loaded from Supabase")
    return jsonify({"error": "COCO rounds are unavailable"}), 503


@rounds.route("/coco_output/<int:image_id>/<int:class_id>.png")
@rounds.route("/coco_output/<version>/<int:image_id>/<int:class_id>.png")
def coco_overlay(image_id, class_id, version=None):
    if version not in COCO_MAP_VERSIONS:
        return jsonify({"error": "Heatmap not found"}), 404
    try:
        data = download_coco_overlay(image_id, class_id, version)
        return send_file(BytesIO(data), mimetype="image/png")
    except FileNotFoundError:
        return jsonify({"error": "This COCO heatmap version is unavailable"}), 404
    except Exception:
        current_app.logger.exception("COCO overlay could not be downloaded from Supabase")
        return jsonify({"error": "Could not load COCO heatmap"}), 502
