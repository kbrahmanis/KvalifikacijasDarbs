const BRUSH_SIZE = 20;
const SELECTION_COLOR = "rgba(255, 0, 0, 0.4)";

export function createDrawing(canvas) {
    const context = canvas.getContext("2d");
    const maskCanvas = document.createElement("canvas");
    const maskContext = maskCanvas.getContext("2d");
    const overlayCanvas = document.createElement("canvas");
    const overlayContext = overlayCanvas.getContext("2d");
    let image;
    let enabled = false;
    let isDrawing = false;
    let lastPosition = null;
    let strokePoints = [];

    function setImage(photo, maxSide, selection) {
        image = photo;
        const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
        const width = Math.max(1, Math.round(image.naturalWidth * scale));
        const height = Math.max(1, Math.round(image.naturalHeight * scale));
        canvas.width = maskCanvas.width = overlayCanvas.width = width;
        canvas.height = maskCanvas.height = overlayCanvas.height = height;
        if (selection) maskContext.putImageData(selection, 0, 0);
        renderCanvas();
    }

    function setEnabled(value) {
        enabled = value;
        if (!enabled) stopDrawing();
    }

    function clear() {
        stopDrawing();
        maskContext.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
        renderCanvas();
    }

    function snapshot() {
        stopDrawing();
        return maskContext.getImageData(0, 0, maskCanvas.width, maskCanvas.height);
    }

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

        // Fill overlay with semi-transparent red
        overlayContext.fillStyle = SELECTION_COLOR;
        overlayContext.fillRect(
            0, 0,
            overlayCanvas.width,
            overlayCanvas.height
        );

        // Keep red only where the mask has been painted
        overlayContext.globalCompositeOperation = "destination-in";
        overlayContext.drawImage(maskCanvas, 0, 0);

        // Restore default drawing mode
        overlayContext.globalCompositeOperation = "source-over";

        // Draw selection over original image
        context.drawImage(overlayCanvas, 0, 0);
    }

    function getPosition(event) {
        const rect = canvas.getBoundingClientRect();

        return {
            x: (event.clientX - rect.left) * canvas.width / rect.width,
            y: (event.clientY - rect.top) * canvas.height / rect.height
        };
    }

    function drawPoint(x, y) {
        maskContext.fillStyle = "white";

        maskContext.beginPath();
        maskContext.arc(x, y, BRUSH_SIZE / 2, 0, Math.PI * 2);
        maskContext.fill();

        renderCanvas();
    }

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

    function autoFillShape() {
        if (strokePoints.length < 3) return;

        const first = strokePoints[0];
        const last = strokePoints[strokePoints.length - 1];

        // Check whether the stroke forms a closed shape
        const distance = Math.hypot(
            last.x - first.x,
            last.y - first.y
        );

        if (distance > BRUSH_SIZE) return;

        // Construct a path from the recorded points
        const path = new Path2D();
        path.moveTo(first.x, first.y);

        for (let i = 1; i < strokePoints.length; i++) {
            path.lineTo(strokePoints[i].x, strokePoints[i].y);
        }

        path.closePath();

        // Fill the enclosed area
        maskContext.fillStyle = "white";
        maskContext.fill(path);

        renderCanvas();
    }

    function startDrawing(event) {
        if (!enabled) return;

        isDrawing = true;
        canvas.setPointerCapture(event.pointerId);

        lastPosition = getPosition(event);
        strokePoints = [lastPosition];

        drawPoint(lastPosition.x, lastPosition.y);
    }

    function continueDrawing(event) {
        if (!isDrawing) return;

        const currentPosition = getPosition(event);

        strokePoints.push(currentPosition);

        drawLine(lastPosition, currentPosition);

        lastPosition = currentPosition;
    }

    function stopDrawing() {
        if (!isDrawing) return;

        isDrawing = false;

        autoFillShape();

        lastPosition = null;
        strokePoints = [];
    }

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

    function scoreUploadedSelection(saliencyMask) {
        const height = saliencyMask.length;
        const width = saliencyMask[0].length;
        const scoringCanvas = document.createElement("canvas");
        scoringCanvas.width = width;
        scoringCanvas.height = height;
        const scoringContext = scoringCanvas.getContext("2d");
        scoringContext.imageSmoothingEnabled = false;
        scoringContext.drawImage(maskCanvas, 0, 0, width, height);
        const pixels = scoringContext.getImageData(0, 0, width, height).data;

        let selectedCount = 0;
        let salientCount = 0;
        let overlapCount = 0;
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const selected = pixels[(y * width + x) * 4 + 3] > 127;
                const salient = saliencyMask[y][x] === 1;
                if (selected) selectedCount++;
                if (salient) salientCount++;
                if (selected && salient) overlapCount++;
            }
        }

        const total = selectedCount + salientCount;
        return total === 0 ? 0 : Math.round(20000 * overlapCount / total) / 100;
    }

    canvas.addEventListener("pointerdown", startDrawing);
    canvas.addEventListener("pointermove", continueDrawing);
    canvas.addEventListener("pointerup", stopDrawing);
    canvas.addEventListener("pointercancel", stopDrawing);
    canvas.addEventListener("lostpointercapture", stopDrawing);

    return { setImage, setEnabled, clear, snapshot, exportMask, scoreUploadedSelection };
}
