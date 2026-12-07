
# from flask import Flask, request, jsonify, send_from_directory
# from script.calculateScore import calculate_similarity

# from PIL import Image
# from io import BytesIO
# import base64
# import binascii

# import json
# import re
# from pathlib import Path

# app = Flask(__name__)

# PREDICTIONS_PATH = (
#     Path(__file__).resolve().parent
#     / "resnet_output"
#     / "predictions.json"
# )

# @app.route("/api/compare", methods=["POST"])
# def compare():
#     try:
#         # Get JSON sent by JavaScript
#         data = request.get_json()

#         if not isinstance(data, dict):
#             return jsonify({"error": "Invalid JSON"}), 400

#         mask_data = data.get("mask")

#         if not isinstance(mask_data, str):
#             return jsonify({"error": "Missing mask"}), 400

#         # Remove Base64 data URL prefix
#         prefix = "data:image/png;base64,"

#         if not mask_data.startswith(prefix):
#             return jsonify({"error": "Invalid image format"}), 400

#         encoded_image = mask_data[len(prefix):]

#         # Convert Base64 string into image bytes
#         image_bytes = base64.b64decode(
#             encoded_image,
#             validate=True
#         )

#         # Open image using PIL
#         user_image = Image.open(BytesIO(image_bytes))
#         user_image.load()

#         user_image_id = data.get("id")

#         # Call our scoring function
#         score = calculate_similarity(user_image, user_image_id)

#         # Return result to JavaScript
#         return jsonify({
#             "score": round(score, 2)
#         })

#     except (ValueError, binascii.Error, OSError):
#         return jsonify({
#             "error": "Could not process selection"
#         }), 400

# @app.route("/")
# def index():
#     return send_from_directory(".", "index.html")


# @app.route("/images/<path:filename>")
# def images(filename):
#     return send_from_directory("images", filename)


# @app.route("/resnet_output/<path:filename>")
# def outputs(filename):
#     # Only expose the generated overlay images
#     if not filename.endswith("_overlay.png"):
#         return jsonify({"error": "Not found"}), 404

#     return send_from_directory("resnet_output", filename)


# @app.route("/api/predictions/<image_name>", methods=["GET"])
# def get_image_predictions(image_name):
#     # Only allow filenames like image_1.jpg
#     if not re.fullmatch(r"image_[1-9]\d*\.jpg", image_name):
#         return jsonify({"error": "Invalid image name"}), 400

#     with open(PREDICTIONS_PATH, "r", encoding="utf-8") as file:
#         predictions = json.load(file)

#     image_predictions = predictions.get(image_name)

#     if image_predictions is None:
#         return jsonify({"error": "Predictions not found"}), 404

#     return jsonify(image_predictions)

# if __name__ == "__main__":
#     app.run(debug=True)


from flask import (
    Flask,
    Request,
    request,
    jsonify,
    send_from_directory,
    send_file
)

from script.calculateScore import calculate_similarity
from supabase_client import supabase

from PIL import Image, ImageOps
from io import BytesIO
from werkzeug.exceptions import RequestEntityTooLarge

import base64
import binascii
import re
from threading import Lock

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

gradcam_lock = Lock()
gradcam_resources = None


def analyze_uploaded_image(image):
    global gradcam_resources

    from script.resNet50script import analyze_image, load_labels, load_model

    with gradcam_lock:
        if gradcam_resources is None:
            gradcam_resources = (load_model(), load_labels())

        model, labels = gradcam_resources
        return analyze_image(image, model, labels)


@app.route(UPLOAD_PATH, methods=["POST"])
def analyze_image_upload():
    try:
        upload = request.files.get("image")
        if upload is None:
            return jsonify({"error": "Choose an image to upload."}), 400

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
        overlay, predictions, heatmap = analyze_uploaded_image(image)
        with BytesIO() as output:
            overlay.save(output, format="PNG")
            encoded_overlay = base64.b64encode(output.getvalue()).decode("ascii")

        return jsonify({
            "overlay": f"data:image/png;base64,{encoded_overlay}",
            "width": overlay.width,
            "height": overlay.height,
            "predictions": predictions,
            "saliencyMask": (heatmap >= 0.4).astype(int).tolist()
        })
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

        # Validate received data
        if not isinstance(mask_data, str):
            return jsonify({"error": "Missing mask"}), 400

        if type(user_image_id) is not int or user_image_id < 1:
            return jsonify({"error": "Invalid image ID"}), 400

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
        # Calculate score using Supabase heatmap
        score = calculate_similarity(
            user_image,
            user_image_id
        )

        return jsonify({
            "score": round(score, 2)
        })

    except Exception:
        app.logger.exception("Similarity calculation failed")

        return jsonify({
            "error": "Could not calculate similarity"
        }), 500


# ==============================
# Main page
# ==============================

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
