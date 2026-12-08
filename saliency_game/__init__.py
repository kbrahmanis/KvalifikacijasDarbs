import os

from flask import Flask

from .config import COCO_CHECKPOINT_NAME, PROJECT_ROOT
from .routes.assets import assets
from .routes.pages import pages
from .routes.rounds import rounds
from .routes.uploads import UploadRequest, uploads
from .services.upload_analysis import UploadAnalyzer


def create_app(config=None):
    app = Flask(__name__)
    app.request_class = UploadRequest
    app.config.from_mapping(
        COCO_CHECKPOINT_PATH=os.environ.get(
            "COCO_CHECKPOINT_PATH", str(PROJECT_ROOT / "models" / COCO_CHECKPOINT_NAME)
        )
    )
    if config:
        app.config.update(config)

    app.extensions["upload_analyzer"] = UploadAnalyzer(app.config["COCO_CHECKPOINT_PATH"])
    app.register_blueprint(pages)
    app.register_blueprint(assets)
    app.register_blueprint(rounds)
    app.register_blueprint(uploads)
    return app
