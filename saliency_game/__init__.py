"""Read project settings and assemble the Flask application.

app.py calls create_app(). The scripts in tools/ use PROJECT_ROOT to find project files.
"""

import os
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask

from .history import history
from .routes import routes
from .uploads import UploadAnalyzer, UploadRequest, uploads

PROJECT_ROOT = Path(__file__).resolve().parents[1]
COCO_CHECKPOINT_NAME = "tresnet_l_COCO__448_90_0.pth"
load_dotenv(PROJECT_ROOT / ".env")


def create_app(config=None):
    """Build the Flask app and register the game and upload routes.

    The optional config mapping overrides project defaults before the upload
    analyzer is created.
    """
    # Flask uses the package name to locate templates and static files.
    app = Flask(__name__)
    app.request_class = UploadRequest
    app.config.update(
        SECRET_KEY=os.environ.get("FLASK_SECRET_KEY"),
        SESSION_COOKIE_NAME="saliency_game_guest",
        SESSION_COOKIE_SAMESITE="Lax",
        SESSION_COOKIE_SECURE=os.environ.get("FLASK_SECURE_COOKIE") == "1",
    )

    default_checkpoint = PROJECT_ROOT / "models" / COCO_CHECKPOINT_NAME
    app.config["COCO_CHECKPOINT_PATH"] = os.environ.get(
        "COCO_CHECKPOINT_PATH", str(default_checkpoint)
    )
    if config:
        app.config.update(config)

    # The analyzer loads and caches each model when an upload first needs it.
    app.extensions["upload_analyzer"] = UploadAnalyzer(app.config["COCO_CHECKPOINT_PATH"])
    app.register_blueprint(routes)
    app.register_blueprint(history)
    app.register_blueprint(uploads)
    return app
