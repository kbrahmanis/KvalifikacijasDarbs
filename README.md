<!--
    Guide for running and navigating the saliency game project.
    Start here to find app.py, the Flask and browser files, and the offline tools.
-->

# Saliency game

A Flask game where players mark the regions they think contributed to an image classification. ImageNet rounds use ResNet-50 with Grad-CAM. COCO rounds use TResNet-v2-L with smoothed HiResCAM. Players can also upload a photo for a practice round.

https://github.com/user-attachments/assets/85d768d3-ae83-4033-97fd-0f23fd478e29

## Run locally

Install the Python dependencies into your environment with `python -m pip install -r requirements.txt`. Set `SUPABASE_URL` and `SUPABASE_SECRET_KEY` in the project-root `.env` file. Flask reads the quiz images, predictions, and maps from Supabase using these server-side credentials.

COCO upload analysis loads the checkpoint from `models/tresnet_l_COCO__448_90_0.pth`. Set `COCO_CHECKPOINT_PATH` to use a different local path. ImageNet and COCO upload analysis both load their models on first use.

```powershell
python app.py
```

Open `http://127.0.0.1:5000/`. The About tab opens first with the rules and category lists.

## Interface languages

The interface defaults to Latvian. The LV/EN switch in the header changes the text in place and remembers the selection in the browser's local storage. Static translations sit next to the Latvian text in the HTML templates. The browser scripts use [language.js](saliency_game/static/js/language.js) to refresh text generated during play.

English displays the model's original category names. Latvian looks them up in [categories-lv.js](saliency_game/static/data/categories-lv.js). The same lookup serves the category lists, predictions, and saved round reviews. Keep the English keys so existing model results and history still match. If a label has no entry, the browser shows the original name.

## Project layout

| Location | Responsibility |
|---|---|
| `app.py` | Flask entry point |
| `saliency_game/__init__.py` | Flask setup and route registration |
| `saliency_game/routes.py` | The home page, stored images, predictions, and quiz score endpoints |
| `saliency_game/storage.py` | Supabase queries, file downloads, and metadata imports |
| `saliency_game/quiz.py` | Decoding saved heatmaps and calculating the Dice score |
| `saliency_game/uploads.py` | Validating photos, choosing a model, and returning a practice round |
| `saliency_game/models.py` | ImageNet, COCO, and heatmap rendering |
| `saliency_game/labels.py` | ImageNet labels shared by the classifier and the About tab |
| `saliency_game/templates/sections/` | About, Guess, Results, and Upload tab markup |
| `saliency_game/static/js/` | `main.js` starts the browser code and connects the tab modules |
| `saliency_game/static/css/` | Shared and tab-specific styles |
| `tools/` | Offline downloads, map generation, database imports, and diagnostics |

Generated checkpoints and overlays are local data. The live quiz uses uploaded Storage objects. Completed session scores and selections are stored in the browser's IndexedDB.

## Read one round from start to finish

1. In `app.py`, follow `create_app()` to see which routes Flask registers.
2. In `static/js/game.js`, read `startSession()` and `renderRound()` to see how the predictions appear before drawing. Follow `submitGuess()` into `shared.js` to see the scoring request sent to Flask.
3. In `routes.py`, read `compare()`. Then follow `score_guess()` in `quiz.py` to the heatmap download in `storage.py` and back to `score_heatmap()` for the overlap calculation.
4. For practice uploads, start with `analyze_image_upload()` in `uploads.py`. Read either classifier's `analyze()` method in `models.py` after you understand how the uploaded photo gets there.

Flask receives HTTP requests. Supabase supplies saved predictions and files. Pillow opens and resizes images. NumPy handles the masks and heatmap arrays. PyTorch calculates gradients, and timm provides the architectures that match the pretrained weights. The browser uses its built-in Canvas and IndexedDB APIs for drawing and saved sessions.
