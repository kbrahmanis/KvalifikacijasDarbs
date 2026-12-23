"""Identify guest players and handle their completed game sessions."""

import base64
from datetime import datetime, timezone
from io import BytesIO
from uuid import UUID, uuid4

from flask import Blueprint, current_app, jsonify, request, session
from PIL import Image
from postgrest.exceptions import APIError
from werkzeug.exceptions import RequestEntityTooLarge

from . import quiz, storage
from .responses import api_error

history = Blueprint("history", __name__, url_prefix="/api/sessions")
MASK_PREFIX = "data:image/png;base64,"
MAX_SESSION_BYTES = 10 * 1024 * 1024
MAX_MASK_PIXELS = 12_000_000


def guest_player_id():
    """Keep the same guest ID in the browser's signed Flask session cookie."""
    if "player_id" not in session:
        session["player_id"] = str(uuid4())
        session.permanent = True
    return session["player_id"]


@history.before_request
def require_session_key():
    """Return a clear error if the deployment cannot sign guest cookies."""
    if not current_app.secret_key:
        return api_error("Sesiju vēsture nav konfigurēta.", "Session history is not configured.", 503)


@history.after_request
def keep_history_private(response):
    """Keep personal results out of HTTP caches."""
    response.headers["Cache-Control"] = "no-store"
    return response


@history.get("")
def list_sessions():
    """List completed sessions for this browser without loading the drawings."""
    try:
        return jsonify(storage.list_game_sessions(guest_player_id()))
    except Exception:
        current_app.logger.exception("Session history could not be loaded")
        return api_error("Neizdevās ielādēt sesiju vēsturi.", "Could not load session history.", 503)


@history.get("/<uuid:session_id>")
def session_rounds(session_id):
    """Return the chosen session's rounds only if the current guest owns it."""
    try:
        return jsonify(storage.load_game_rounds(guest_player_id(), str(session_id)))
    except FileNotFoundError:
        return api_error("Sesija nav atrasta.", "Session not found.", 404)
    except Exception:
        current_app.logger.exception("Session rounds could not be loaded")
        return api_error("Neizdevās ielādēt sesijas kārtas.", "Could not load the session rounds.", 503)


@history.post("")
def save_session():
    """Validate a completed session, then save its rows together."""
    request.max_content_length = MAX_SESSION_BYTES
    try:
        completed = validate_completed_session(request.get_json(silent=True))
    except RequestEntityTooLarge:
        return api_error("Sesijas dati pārsniedz atļauto izmēru.", "This session is too large to save.", 413)
    except (ValueError, OSError, OverflowError, SyntaxError, Image.DecompressionBombError):
        return api_error("Sesijas dati nav derīgi.", "Invalid completed session data.", 400)

    try:
        storage.save_game_session(guest_player_id(), completed)
    except APIError as error:
        if error.code == "23503":
            return api_error("Sesijā ir nezināms attēls.", "The session contains an unknown image.", 400)
        if error.code == "23505":
            return api_error("Šo sesiju nevar saglabāt.", "This session could not be saved.", 409)
        current_app.logger.exception("Session could not be saved")
        return api_error("Neizdevās saglabāt sesiju.", "Could not save the session.", 503)
    except Exception:
        current_app.logger.exception("Session could not be saved")
        return api_error("Neizdevās saglabāt sesiju.", "Could not save the session.", 503)
    return jsonify({"id": completed["id"]})


def validate_completed_session(data):
    """Translate the browser payload into the fields needed by the database."""
    if not isinstance(data, dict):
        raise ValueError("Expected a JSON object")
    session_id = data.get("id")
    mode = data.get("mode")
    finished_at = data.get("finishedAt")
    rounds = data.get("rounds")
    if not isinstance(session_id, str) or type(finished_at) is not int:
        raise ValueError("Invalid session ID or finish date")
    if mode not in ("classic", "coco") or not isinstance(rounds, list) or len(rounds) not in (5, 10, 20):
        raise ValueError("Invalid game mode or round count")

    completed = {
        "id": str(UUID(session_id)),
        "mode": mode,
        "finished_at": datetime.fromtimestamp(finished_at / 1000, tz=timezone.utc).isoformat(),
        "rounds": [validate_round(item, mode) for item in rounds],
    }
    if len({item["image_name"] for item in completed["rounds"]}) != len(rounds):
        raise ValueError("Repeated image in a session")
    return completed


def validate_round(item, mode):
    """Validate a private score, the original drawing, and the optional COCO target."""
    if not isinstance(item, dict):
        raise ValueError("Expected a round object")
    image_number = item.get("imageId")
    score = item.get("score")
    selection = item.get("selection")
    target = item.get("target")
    if type(image_number) is not int or image_number < 1:
        raise ValueError("Invalid image number")
    if type(score) not in (int, float) or not 0 <= score <= 100:
        raise ValueError("Invalid score")
    if not isinstance(selection, str) or not selection.startswith(MASK_PREFIX):
        raise ValueError("Expected a PNG drawing")
    png = base64.b64decode(selection.removeprefix(MASK_PREFIX), validate=True)
    with Image.open(BytesIO(png), formats=["PNG"]) as drawing:
        if drawing.width * drawing.height > MAX_MASK_PIXELS:
            raise ValueError("Drawing exceeds the pixel limit")
        drawing.verify()

    saved_round = {"image_name": f"image_{image_number}.jpg", "score": score, "selection_png": selection}
    if mode == "classic" and target is None:
        return saved_round
    if mode != "coco" or not isinstance(target, dict):
        raise ValueError("Invalid target for this game mode")
    class_id, category, version = target.get("class_id"), target.get("category"), target.get("map_version")
    if type(class_id) is not int or not 0 <= class_id < 80:
        raise ValueError("Invalid COCO class ID")
    if not isinstance(category, str) or not category.strip() or len(category) > 100:
        raise ValueError("Invalid COCO category")
    if version not in quiz.COCO_MAP_VERSIONS:
        raise ValueError("Invalid COCO map version")
    saved_round.update(class_id=class_id, category=category, map_version=version)
    return saved_round
