"""Serve the game page, quiz images, predictions, and scores.

__init__.py registers this blueprint. storage.py handles the Supabase lookups,
and quiz.py scores the player's guesses.
"""

import base64
import re
from io import BytesIO

from flask import Blueprint, current_app, jsonify, render_template, request, send_file
from PIL import Image

from . import quiz, storage
from .labels import IMAGENET_LABELS_URL, get_imagenet_labels
from .responses import api_error

routes = Blueprint("routes", __name__)
# Match the generated filename exactly. The image number begins at 1 and can have more digits.
OVERLAY_PATTERN = r"image_[1-9]\d*_overlay\.png"
MASK_PREFIX = "data:image/png;base64,"
COCO_CLASS_COUNT = 80


@routes.get("/")
def index():
    """Render the main game page.

    About opens first, with Guess, Upload image, and Results available as other tabs.
    """
    return render_template("index.html", imagenet_labels_url=IMAGENET_LABELS_URL)


@routes.get("/api/categories/imagenet")
def imagenet_categories():
    """Return the full list of labels for the About tab."""
    try:
        return jsonify(get_imagenet_labels())
    except (OSError, ValueError):
        current_app.logger.exception("Could not load the ImageNet categories")
        return api_error(
            "Neizdevās ielādēt ImageNet kategoriju sarakstu.",
            "Could not load the ImageNet category list.",
            502,
        )


@routes.get("/images/<path:filename>")
def original_image(filename):
    """Send an original quiz photo as JPEG.

    The game canvas and round review both use this route.
    """
    if not re.fullmatch(storage.IMAGE_PATTERN, filename):
        return api_error("Nederīgs attēla nosaukums.", "Invalid image name.", 400)
    try:
        row = storage.image_row("name", filename, "image_path")
        data = storage.download("images", row["image_path"])
        return send_file(BytesIO(data), mimetype="image/jpeg")
    except FileNotFoundError:
        return api_error("Attēls nav atrasts.", "Image not found.", 404)
    except Exception:
        current_app.logger.exception("Image retrieval failed")
        return api_error("Neizdevās ielādēt attēlu.", "Could not retrieve the image.", 500)


@routes.get("/resnet_output/<path:filename>")
def imagenet_overlay(filename):
    """Send the precomputed ImageNet overlay as PNG.

    Use the expected overlay path to find the matching image row.
    """
    if not re.fullmatch(OVERLAY_PATTERN, filename):
        return api_error("Nederīgs siltumkartes nosaukums.", "Invalid heatmap file name.", 400)
    try:
        row = storage.image_row("overlay_path", f"overlays/{filename}", "overlay_path")
        data = storage.download("overlays", row["overlay_path"])
        return send_file(BytesIO(data), mimetype="image/png")
    except FileNotFoundError:
        return api_error("Siltumkarte nav atrasta.", "Heatmap not found.", 404)
    except Exception:
        current_app.logger.exception("Overlay retrieval failed")
        return api_error("Neizdevās ielādēt siltumkarti.", "Could not load the heatmap.", 500)


@routes.get("/api/predictions/<image_name>")
def imagenet_predictions(image_name):
    """Return one quiz image's saved ImageNet predictions as JSON.

    The browser displays these predictions before the player makes a guess.
    """
    if not re.fullmatch(storage.IMAGE_PATTERN, image_name):
        return api_error("Nederīgs attēla nosaukums.", "Invalid image name.", 400)
    try:
        row = storage.image_row("name", image_name, "predictions")
        return jsonify(row["predictions"])
    except FileNotFoundError:
        return api_error("Prognozes nav atrastas.", "Predictions not found.", 404)
    except Exception:
        current_app.logger.exception("Prediction retrieval failed")
        return api_error("Neizdevās ielādēt prognozes.", "Could not load predictions.", 500)


@routes.get("/api/coco/predictions")
def coco_predictions():
    """Return the catalog of COCO predictions keyed by image number.

    The browser uses it to pick session images and fill the class dropdown.
    """
    try:
        catalog = storage.load_coco_predictions()
        if catalog:
            return jsonify(catalog)
    except Exception:
        current_app.logger.exception("COCO predictions could not be loaded from Supabase")
    return api_error("COCO kārtas pašlaik nav pieejamas.", "COCO rounds are currently unavailable.", 503)


@routes.get("/coco_output/<int:image_id>/<int:class_id>.png")
@routes.get("/coco_output/<version>/<int:image_id>/<int:class_id>.png")
def coco_overlay(image_id, class_id, version=None):
    """Send the PNG overlay for the selected COCO class and map version.

    The shorter URL supports older predictions saved without a version.
    """
    if version not in quiz.COCO_MAP_VERSIONS:
        return api_error("Siltumkarte nav atrasta.", "Heatmap not found.", 404)
    try:
        data = storage.download_coco_file(
            image_id, class_id, version, "coco_overlay_paths", "overlays"
        )
        return send_file(BytesIO(data), mimetype="image/png")
    except FileNotFoundError:
        return api_error(
            "Šī COCO siltumkartes versija nav pieejama.",
            "This COCO heatmap version is unavailable.",
            404,
        )
    except Exception:
        current_app.logger.exception("COCO overlay could not be downloaded from Supabase")
        return api_error("Neizdevās ielādēt COCO siltumkarti.", "Could not load the COCO heatmap.", 502)


@routes.post("/api/compare")
def compare():
    """Validate the submitted PNG selection and score it against a saved heatmap.

    COCO requests identify the selected class and can specify a heatmap version.
    """
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return api_error("Nederīgi JSON dati.", "Invalid JSON.", 400)

    mask = data.get("mask")
    image_id = data.get("id")
    class_id = data.get("class_id")
    map_version = data.get("map_version")
    if not isinstance(mask, str):
        return api_error("Nav saņemts iezīmējums.", "Missing selection.", 400)
    # Check the exact type so JSON true and false cannot count as Python integers.
    if type(image_id) is not int or image_id < 1:
        return api_error("Nederīgs attēla identifikators.", "Invalid image ID.", 400)
    # COCO class indices in this classifier run from 0 to 79. ImageNet requests omit class_id.
    if "class_id" in data and (
        type(class_id) is not int or not 0 <= class_id < COCO_CLASS_COUNT
    ):
        return api_error("Nederīgs COCO kategorijas identifikators.", "Invalid COCO class ID.", 400)
    if map_version is not None and (
        class_id is None or map_version not in quiz.COCO_MAP_VERSIONS
    ):
        return api_error("Nederīga COCO siltumkartes versija.", "Invalid COCO heatmap version.", 400)
    if not mask.startswith(MASK_PREFIX):
        return api_error("Nederīgs attēla formāts.", "Invalid image format.", 400)

    try:
        # Remove the data URL header so Pillow receives the decoded PNG bytes.
        mask_bytes = base64.b64decode(mask.removeprefix(MASK_PREFIX), validate=True)
        with Image.open(BytesIO(mask_bytes)) as source:
            selection = source.convert("L")
    except (ValueError, OSError, Image.DecompressionBombError):
        return api_error("Neizdevās apstrādāt iezīmējumu.", "Could not process the selection.", 400)

    try:
        score = quiz.score_guess(selection, image_id, class_id, map_version)
        return jsonify({"score": round(score, 2)})
    except FileNotFoundError:
        return api_error("Siltumkarte nav atrasta.", "Heatmap not found.", 404)
    except Exception:
        current_app.logger.exception("Similarity calculation failed")
        return api_error(
            "Neizdevās aprēķināt līdzības vērtējumu.",
            "Could not calculate the similarity score.",
            500,
        )
