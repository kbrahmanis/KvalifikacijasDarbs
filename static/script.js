
/* 
   1. CONFIGURATION
*/

let IMAGE_PATH = "/images/image_";
let HEATMAP_PATH = "/resnet_output/image_";
let IMAGE_ID = 1;
const IMAGE_COUNT = 50;

const API_URL = "/api/compare";

const BRUSH_SIZE = 20;
const SELECTION_COLOR = "rgba(255, 0, 0, 0.4)";


/* 
   2. CANVAS AND ELEMENT SETUP
*/

// HTML elements
const canvas = document.getElementById("imageCanvas");
const context = canvas.getContext("2d");

const heatmapImage = document.getElementById("imageHeatmap");
const similarityScore = document.getElementById("similarityScore");
const aiPredictions = document.getElementById("results");

const clearButton = document.getElementById("clearButton");
const submitButton = document.getElementById("submitButton");
const nextButton = document.getElementById("nextButton");
const roundLabel = document.getElementById("roundLabel");
const guessTab = document.getElementById("guessTab");
const uploadTab = document.getElementById("uploadTab");
const guessPanel = document.getElementById("guessPanel");
const uploadPanel = document.getElementById("uploadPanel");
const uploadForm = document.getElementById("uploadForm");
const analyzeButton = document.getElementById("analyzeButton");
const uploadStatus = document.getElementById("uploadStatus");
const uploadResults = document.getElementById("uploadResults");

let latestUpload = null;
let uploadedRound = null;
let roundNumber = 0;

// Invisible canvas for storing user selections
const maskCanvas = document.createElement("canvas");
const maskContext = maskCanvas.getContext("2d");

// Invisible canvas for rendering the red overlay
const overlayCanvas = document.createElement("canvas");
const overlayContext = overlayCanvas.getContext("2d");

// Original image
const image = new Image();

// Drawing state
let isDrawing = false;
let lastPosition = null;
let strokePoints = [];

// Hide results initially
heatmapImage.hidden = true;
similarityScore.textContent = "";
nextButton.hidden = true;
aiPredictions.hidden = true;

/* 
   3. IMAGE LOADING
*/

function loadImage() {
    roundNumber++;
    isDrawing = false;
    lastPosition = null;
    strokePoints = [];
    hideResults();
    nextButton.hidden = true;
    clearButton.disabled = true;
    canvas.hidden = true;
    roundLabel.textContent = uploadedRound
        ? "Your uploaded image"
        : `Image ${IMAGE_ID} of ${IMAGE_COUNT}`;

    image.onload = () => {
        const scale = uploadedRound
            ? Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight))
            : 1;
        const width = Math.max(1, Math.round(image.naturalWidth * scale));
        const height = Math.max(1, Math.round(image.naturalHeight * scale));

        // Match all canvas dimensions to the original image
        canvas.width = width;
        canvas.height = height;

        maskCanvas.width = width;
        maskCanvas.height = height;

        overlayCanvas.width = width;
        overlayCanvas.height = height;

        canvas.hidden = false;
        clearButton.disabled = false;
        renderCanvas();
    };

    image.onerror = () => {
        similarityScore.textContent = "Could not load the image for this round.";
    };

    image.src = uploadedRound
        ? uploadedRound.original
        : IMAGE_PATH + IMAGE_ID + ".jpg";
}


/* 
   4. CANVAS RENDERING
*/

// Redraw original image with the user's selection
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


// Convert pointer coordinates to image coordinates
function getPosition(event) {
    const rect = canvas.getBoundingClientRect();

    return {
        x: (event.clientX - rect.left) * canvas.width / rect.width,
        y: (event.clientY - rect.top) * canvas.height / rect.height
    };
}


/* 
   5. DRAWING FUNCTIONS
*/

// Draw a single brush point
function drawPoint(x, y) {
    maskContext.fillStyle = "white";

    maskContext.beginPath();
    maskContext.arc(x, y, BRUSH_SIZE / 2, 0, Math.PI * 2);
    maskContext.fill();

    renderCanvas();
}


// Draw a continuous line between two points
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


// Automatically fill a closed shape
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


/* 
   6. POINTER EVENT HANDLERS
*/

function startDrawing(event) {
    if (!image.complete || !image.naturalWidth) return;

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


/* 
   7. SELECTION MANAGEMENT
*/

// Clear the user's selection and previous results
function clearSelection() {
    if (canvas.hidden) return;
    maskContext.clearRect(
        0, 0,
        maskCanvas.width,
        maskCanvas.height
    );

    renderCanvas();

    hideResults();
}

function hideResults() {
    heatmapImage.hidden = true;
    heatmapImage.removeAttribute("src");
    similarityScore.textContent = "";
    aiPredictions.hidden = true;
}


// Convert selection into a black-and-white PNG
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
   8. BACKEND COMMUNICATION
*/

// Send user selection to Python and retrieve similarity score
async function calculateScore(maskData, image_id) {
    const response = await fetch(API_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            mask: maskData,
            id: image_id
        })
    });

    const result = await response.json();

    if (!response.ok) {
        throw new Error(
            result.error || "Comparison failed"
        );
    }

    return result.score;
}

async function getPredictions() {
    const imageName = IMAGE_PATH.split("/").pop() + IMAGE_ID + ".jpg";

    const response = await fetch(
        `/api/predictions/${encodeURIComponent(imageName)}`
    );

    if (!response.ok) {
        throw new Error("Failed to load predictions");
    }

    return await response.json();
}

// Display the five predictions
function displayPredictions(predictions, container) {
    // Remove previous results
    container.replaceChildren();

    for (const prediction of predictions) {
        const item = document.createElement("p");

        item.textContent =
            `${prediction.category}: ${prediction.confidence.toFixed(2)}%`;

        container.appendChild(item);
    }

}

// Display the similarity score and Grad-CAM overlay
function displayResults(score) {
    similarityScore.textContent =
        `Similarity score: ${score}%`;

    heatmapImage.src = uploadedRound
        ? uploadedRound.overlay
        : HEATMAP_PATH + IMAGE_ID + "_overlay.png";
    heatmapImage.hidden = false;
    aiPredictions.hidden = false;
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

async function submitSelection() {
    if (canvas.hidden || submitButton.disabled) return;

    const submittedRound = roundNumber;
    submitButton.disabled = true;
    nextButton.disabled = true;
    hideResults();

    try {
        let score;
        let predictions;
        if (uploadedRound) {
            score = scoreUploadedSelection(uploadedRound.saliencyMask);
            predictions = uploadedRound.predictions;
            showUploadResults(uploadedRound);
        } else {
            score = await calculateScore(exportMask(), IMAGE_ID);
            if (submittedRound !== roundNumber) return;
            predictions = await getPredictions();
        }
        if (submittedRound !== roundNumber) return;

        displayResults(score);
        displayPredictions(predictions, document.getElementById("predictions"));
        nextButton.textContent = uploadedRound ? "Return to quiz" : "Next";
        nextButton.hidden = false;
    } catch (error) {
        if (submittedRound !== roundNumber) return;
        console.error("Submission failed:", error);
        similarityScore.textContent = "Could not calculate similarity score.";
    } finally {
        submitButton.disabled = false;
        nextButton.disabled = false;
    }
}

function getNextImage() {
    if (uploadedRound) {
        uploadedRound = null;
    } else {
        IMAGE_ID = IMAGE_ID % IMAGE_COUNT + 1;
    }

    loadImage();
}

function showTab(tab) {
    const guessing = tab === guessTab;
    guessPanel.hidden = !guessing;
    uploadPanel.hidden = guessing;
    guessTab.setAttribute("aria-selected", String(guessing));
    uploadTab.setAttribute("aria-selected", String(!guessing));
    guessTab.tabIndex = guessing ? 0 : -1;
    uploadTab.tabIndex = guessing ? -1 : 0;
    tab.focus();
}

function showUploadResults(upload) {
    document.getElementById("uploadOriginal").src = upload.original;
    document.getElementById("uploadOverlay").src = upload.overlay;
    displayPredictions(upload.predictions, document.getElementById("uploadPredictions"));
    uploadResults.hidden = false;
    uploadStatus.textContent = "Analysis complete.";
}

async function submitUpload(event) {
    event.preventDefault();
    if (analyzeButton.disabled) return;

    const formData = new FormData(uploadForm);
    analyzeButton.disabled = true;
    uploadStatus.textContent = "Analyzing image…";

    let originalUrl;
    try {
        const response = await fetch("/api/analyze-image", {
            method: "POST",
            body: formData
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result) {
            throw new Error(result?.error || "Could not analyze the image.");
        }

        originalUrl = URL.createObjectURL(formData.get("image"));
        const preview = new Image();
        preview.src = originalUrl;
        await preview.decode();

        if (latestUpload) URL.revokeObjectURL(latestUpload.original);
        latestUpload = { ...result, original: originalUrl };
        uploadedRound = latestUpload;
        uploadResults.hidden = true;
        document.getElementById("uploadOriginal").removeAttribute("src");
        document.getElementById("uploadOverlay").removeAttribute("src");
        document.getElementById("uploadPredictions").replaceChildren();
        uploadStatus.textContent = "Image ready. Submit your guess to see the results.";
        loadImage();
        showTab(guessTab);
    } catch (error) {
        if (originalUrl) URL.revokeObjectURL(originalUrl);
        uploadStatus.textContent = error.message || "Could not analyze the image.";
    } finally {
        analyzeButton.disabled = false;
    }
}

/* 
   9. EVENT LISTENERS
*/

// Canvas drawing
canvas.addEventListener("pointerdown", startDrawing);
canvas.addEventListener("pointermove", continueDrawing);

canvas.addEventListener("pointerup", stopDrawing);
canvas.addEventListener("pointercancel", stopDrawing);
canvas.addEventListener("lostpointercapture", stopDrawing);

// Buttons
clearButton.addEventListener("click", clearSelection);
submitButton.addEventListener("click", submitSelection);
nextButton.addEventListener("click", getNextImage);
uploadForm.addEventListener("submit", submitUpload);
guessTab.addEventListener("click", () => showTab(guessTab));
uploadTab.addEventListener("click", () => showTab(uploadTab));

for (const tab of [guessTab, uploadTab]) {
    tab.addEventListener("keydown", (event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            showTab(tab === guessTab ? uploadTab : guessTab);
        }
    });
}

/* 
   10. INITIALIZATION
*/

loadImage();
