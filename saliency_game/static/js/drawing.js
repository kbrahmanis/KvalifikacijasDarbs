/*
 * Draw the player's canvas selection, export it for quiz scoring, and score practice guesses.
 * game.js creates and calls this drawing tool for both quiz and practice rounds.
 */

const BRUSH_SIZE = 20;
const SELECTION_COLOR = "rgba(255, 0, 0, 0.4)";

/*
 * Set up a visible canvas and two hidden canvases used while drawing.
 * Attach the pointer handlers and expose the drawing operations that game.js needs.
 */
export function createDrawing(canvas) {
    const context = canvas.getContext("2d");
    // The mask stores which pixels were selected. The overlay canvas colors that mask red.
    // The visible canvas draws the photo and then the colored selection.
    const maskCanvas = document.createElement("canvas");
    const maskContext = maskCanvas.getContext("2d");
    const overlayCanvas = document.createElement("canvas");
    const overlayContext = overlayCanvas.getContext("2d");
    let image;
    let enabled = false;
    let strokePoints = [];

    /*
     * Set the photo, resize the canvases, and restore an optional saved selection.
     * Use the natural image proportions, including when a tiny practice photo needs a larger canvas.
     */
    function setImage(photo, selection, minimumLongSide) {
        image = photo;
        // Divide the requested long side by the actual long side.
        // A scale of at least 1 gives small uploads more drawing pixels without shrinking larger photos.
        const scale = Math.max(1, minimumLongSide / Math.max(image.naturalWidth, image.naturalHeight));
        const width = Math.round(image.naturalWidth * scale);
        const height = Math.round(image.naturalHeight * scale);
        canvas.width = maskCanvas.width = overlayCanvas.width = width;
        canvas.height = maskCanvas.height = overlayCanvas.height = height;
        if (selection) maskContext.putImageData(selection, 0, 0);
        renderCanvas();
    }

    /*
     * Control whether a new pointer stroke can begin.
     * Finish any active stroke when the game locks the board.
     */
    function setEnabled(value) {
        enabled = value;
        if (!enabled) stopDrawing();
    }

    /*
     * Remove the current selection and redraw the original photo.
     * Finish any active stroke before clearing the mask pixels.
     */
    function clear() {
        stopDrawing();
        maskContext.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
        renderCanvas();
    }

    /*
     * Get a copy of the current selection pixels for a paused quiz.
     * game.js can pass this copy back to setImage() when the quiz resumes.
     */
    function snapshot() {
        stopDrawing();
        return maskContext.getImageData(0, 0, maskCanvas.width, maskCanvas.height);
    }

    /*
     * Redraw the photo and put the translucent red selection over it.
     * Keep the underlying scoring mask separate from the colors displayed to the player.
     */
    function renderCanvas() {
        // Restore original image
        context.fillStyle = "white";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);

        // Clear previous overlay
        overlayContext.clearRect(
            0, 0,
            overlayCanvas.width,
            overlayCanvas.height
        );

        // Paint red only where the player has drawn on the mask.
        overlayContext.drawImage(maskCanvas, 0, 0);
        // With source-in, the red fill appears only where the copied selection already contains pixels.
        overlayContext.globalCompositeOperation = "source-in";
        overlayContext.fillStyle = SELECTION_COLOR;
        overlayContext.fillRect(
            0, 0,
            overlayCanvas.width,
            overlayCanvas.height
        );

        // Restore default drawing mode
        overlayContext.globalCompositeOperation = "source-over";

        // Draw selection over original image
        context.drawImage(overlayCanvas, 0, 0);
    }

    /*
     * Translate a pointer position on the page into a pixel position in the canvas.
     * Scale the coordinates because CSS can display the canvas at a different size from its pixel grid.
     */
    function getPosition(event) {
        const rect = canvas.getBoundingClientRect();

        return {
            x: (event.clientX - rect.left) * canvas.width / rect.width,
            y: (event.clientY - rect.top) * canvas.height / rect.height
        };
    }

    /*
     * Paint a round white mark at the start of a stroke.
     * The circle uses half the brush width as its radius and covers a full turn of 2 pi radians.
     */
    function drawPoint(x, y) {
        maskContext.fillStyle = "white";

        maskContext.beginPath();
        maskContext.arc(x, y, BRUSH_SIZE / 2, 0, Math.PI * 2);
        maskContext.fill();

        renderCanvas();
    }

    /*
     * Connect two pointer positions with a rounded white stroke on the mask.
     * Redraw the visible canvas so the player sees the updated selection.
     */
    function drawLine(from, to) {
        maskContext.strokeStyle = "white";
        maskContext.lineWidth = BRUSH_SIZE;
        maskContext.lineCap = "round";
        maskContext.lineJoin = "round";

        maskContext.beginPath();
        maskContext.moveTo(from.x, from.y);
        maskContext.lineTo(to.x, to.y);
        maskContext.stroke();

        renderCanvas();
    }

    /*
     * Fill the region inside a stroke when its end is close to its start.
     * Require at least three points and use the brush width as the closing distance.
     */
    function autoFillShape() {
        if (strokePoints.length < 3) return;
        const first = strokePoints[0];
        const last = strokePoints.at(-1);
        // Fill a loop when the player finishes close to the starting point.
        if (Math.hypot(last.x - first.x, last.y - first.y) > BRUSH_SIZE) return;

        maskContext.beginPath();
        maskContext.moveTo(first.x, first.y);
        for (const point of strokePoints.slice(1)) {
            maskContext.lineTo(point.x, point.y);
        }
        maskContext.closePath();
        maskContext.fillStyle = "white";
        maskContext.fill();
        renderCanvas();
    }

    /*
     * Begin a stroke on an enabled canvas and draw its first point.
     * Capture the pointer so the canvas keeps receiving events when the pointer leaves its edge.
     */
    function startDrawing(event) {
        if (!enabled) return;
        const point = getPosition(event);
        canvas.setPointerCapture(event.pointerId);
        strokePoints = [point];
        drawPoint(point.x, point.y);
    }

    /*
     * Extend an active stroke from the previous point to the newest one.
     * Save the new point so the next move can continue from it.
     */
    function continueDrawing(event) {
        if (!strokePoints.length) return;
        const point = getPosition(event);
        // An index of -1 with at() refers to the last stored point.
        drawLine(strokePoints.at(-1), point);
        strokePoints.push(point);
    }

    /*
     * Finish the current stroke and fill it if it forms a loop.
     * Empty the point list so later pointer moves cannot extend that stroke.
     */
    function stopDrawing() {
        autoFillShape();
        strokePoints = [];
    }

    /*
     * Build a black-and-white PNG of the player's selection for Flask or session review.
     * Use a separate canvas so the exported image contains only the mask.
     */
    function exportMask() {
        const exportCanvas = document.createElement("canvas");

        exportCanvas.width = maskCanvas.width;
        exportCanvas.height = maskCanvas.height;

        const exportContext = exportCanvas.getContext("2d");

        // Black = unselected
        exportContext.fillStyle = "black";
        exportContext.fillRect(
            0, 0,
            exportCanvas.width,
            exportCanvas.height
        );

        // White = selected
        exportContext.drawImage(maskCanvas, 0, 0);

        return exportCanvas.toDataURL("image/png");
    }

    /*
     * Compare the player's mask to the binary mask returned with an uploaded photo.
     * Resize the selection to the model grid and calculate the Dice overlap in the browser.
     */
    function scoreUploadedSelection(saliencyMask) {
        const height = saliencyMask.length;
        const width = saliencyMask[0].length;
        const scoringCanvas = document.createElement("canvas");
        scoringCanvas.width = width;
        scoringCanvas.height = height;
        const scoringContext = scoringCanvas.getContext("2d");
        // Copy the selection to the smaller scoring grid without blending across its boundaries.
        scoringContext.imageSmoothingEnabled = false;
        scoringContext.drawImage(maskCanvas, 0, 0, width, height);
        const pixels = scoringContext.getImageData(0, 0, width, height).data;

        let selectedCount = 0;
        let salientCount = 0;
        let overlapCount = 0;
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                // Canvas pixels are stored as four values per pixel in red, green, blue, alpha order.
                // The fourth value is opacity. Values above 127 count as selected.
                const selected = pixels[(y * width + x) * 4 + 3] > 127;
                const salient = saliencyMask[y][x] === 1;
                if (selected) selectedCount++;
                if (salient) salientCount++;
                if (selected && salient) overlapCount++;
            }
        }

        const total = selectedCount + salientCount;
        // Use twice the overlap divided by the combined mask size and multiply by 100 for a percentage.
        // The extra factor of 100 lets Math.round() round to two decimal places.
        return total === 0 ? 0 : Math.round(20000 * overlapCount / total) / 100;
    }

    canvas.addEventListener("pointerdown", startDrawing);
    canvas.addEventListener("pointermove", continueDrawing);
    canvas.addEventListener("pointerup", stopDrawing);
    canvas.addEventListener("pointercancel", stopDrawing);
    canvas.addEventListener("lostpointercapture", stopDrawing);

    return { setImage, setEnabled, clear, snapshot, exportMask, scoreUploadedSelection };
}
