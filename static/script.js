
/* 
   1. CONFIGURATION
*/

const IMAGE_PATH = "/images/image_";
const HEATMAP_PATH = "/resnet_output/image_";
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
const resultsTab = document.getElementById("resultsTab");
const tabs = [guessTab, uploadTab, resultsTab];
const uploadForm = document.getElementById("uploadForm");
const uploadModel = document.getElementById("uploadModel");
const analyzeButton = document.getElementById("analyzeButton");
const uploadStatus = document.getElementById("uploadStatus");
const uploadResults = document.getElementById("uploadResults");
const guessBoard = document.getElementById("guessBoard");
const sessionForm = document.getElementById("sessionForm");
const sessionLength = document.getElementById("sessionLength");
const sessionMode = document.getElementById("sessionMode");
const startSessionButton = document.getElementById("startSessionButton");
const sessionStartStatus = document.getElementById("sessionStartStatus");
const guessInstructions = document.getElementById("guessInstructions");
const defaultGuessInstruction = guessInstructions.textContent.trim();
const targetPicker = document.getElementById("targetPicker");
const targetClass = document.getElementById("targetClass");
const targetPrompt = document.getElementById("targetPrompt");
const sessionProgress = document.getElementById("sessionProgress");
const sessionCompleted = document.getElementById("sessionCompleted");
const sessionMeter = document.getElementById("sessionMeter");
const sessionAverage = document.getElementById("sessionAverage");
const sessionReview = document.getElementById("sessionReview");
const reviewHeading = document.getElementById("reviewHeading");
const roundScores = document.getElementById("roundScores");
const roundReview = document.getElementById("roundReview");
const roundReviewHeading = document.getElementById("roundReviewHeading");
const reviewOriginal = document.getElementById("reviewOriginal");
const reviewHeatmap = document.getElementById("reviewHeatmap");
const reviewHeatmapCaption = document.getElementById("reviewHeatmapCaption");
const reviewMask = document.getElementById("reviewMask");
const reviewStatus = document.getElementById("reviewStatus");
const reviewComparison = document.getElementById("reviewComparison");
const historyStatus = document.getElementById("historyStatus");
const historyPicker = document.getElementById("historyPicker");
const historySelect = document.getElementById("historySelect");

let latestUpload = null;
let uploadedRound = null;
let roundNumber = 0;
let session = null;
const sessionHistory = [];
let selectedSession = null;
let historyStorageError = false;
let reviewRequest = 0;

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
    nextButton.disabled = false;
    clearButton.disabled = true;
    submitButton.disabled = true;
    canvas.hidden = true;
    guessBoard.hidden = !uploadedRound && !session;
    sessionForm.hidden = !guessBoard.hidden;
    sessionProgress.hidden = !session || Boolean(uploadedRound);
    const cocoRound = !uploadedRound && session?.mode === "coco";
    targetPicker.hidden = !cocoRound;
    targetClass.disabled = true;
    guessInstructions.hidden = guessBoard.hidden || cocoRound;
    guessInstructions.textContent = uploadedRound?.target
        ? `Mark the area you think contributed most to the prediction “${uploadedRound.target.category}”.`
        : defaultGuessInstruction;
    if (guessBoard.hidden) {
        roundLabel.textContent = "";
        image.onload = null;
        image.onerror = null;
        return;
    }

    if (uploadedRound) {
        const model = uploadedRound.model === "coco" ? "COCO" : "ImageNet";
        roundLabel.textContent = `Practice round · ${model} · Your uploaded image`;
        nextButton.textContent = session ? "Resume session" : "Back to sessions";
        nextButton.hidden = false;
    } else {
        roundLabel.textContent = `Round ${session.index + 1} of ${session.imageIds.length}`;
        updateSessionProgress();
        if (cocoRound) showCocoTargets();
    }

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

        if (!uploadedRound && session.pausedMask) {
            maskContext.putImageData(session.pausedMask, 0, 0);
            session.pausedMask = null;
        }

        canvas.hidden = false;
        const result = uploadedRound ? null : session.rounds[session.index];
        const alreadyScored = Boolean(result);
        clearButton.disabled = alreadyScored;
        submitButton.disabled = alreadyScored;
        targetClass.disabled = !cocoRound || alreadyScored;
        renderCanvas();
        if (result) {
            showRoundResult(result.score, result.predictions, result.target);
        }
    };

    image.onerror = () => {
        similarityScore.textContent = "Could not load the image for this round.";
    };

    image.src = uploadedRound
        ? uploadedRound.original
        : IMAGE_PATH + session.imageIds[session.index] + ".jpg";
}


/* 
   4. CANVAS RENDERING
*/

function showCocoTargets() {
    const predictions = session.cocoPredictions[session.imageIds[session.index]];
    session.targetClassId ??= predictions[0].class_id;
    targetClass.replaceChildren();
    predictions.forEach((prediction, index) => {
        const option = document.createElement("option");
        option.value = String(prediction.class_id);
        option.textContent = index === 0 ? `${prediction.category} (top prediction)` : prediction.category;
        targetClass.appendChild(option);
    });
    targetClass.value = String(session.targetClassId);
    updateTargetPrompt();
}

function updateTargetPrompt() {
    const prediction = session.cocoPredictions[session.imageIds[session.index]]
        .find(item => item.class_id === session.targetClassId);
    targetPrompt.textContent = `Mark the area you think contributed most to the prediction “${prediction.category}”.`;
}

function changeCocoTarget() {
    if (targetClass.disabled) return;
    stopDrawing();
    session.targetClassId = Number(targetClass.value);
    clearSelection();
    updateTargetPrompt();
}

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
    if (clearButton.disabled || !image.complete || !image.naturalWidth) return;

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
async function calculateScore(maskData, imageId, target) {
    const response = await fetch(API_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            mask: maskData,
            id: imageId,
            class_id: target?.class_id,
            map_version: target?.map_version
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

async function getPredictions(imageId) {
    const imageName = IMAGE_PATH.split("/").pop() + imageId + ".jpg";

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

function roundOverlayUrl(imageId, target) {
    if (!target) return HEATMAP_PATH + imageId + "_overlay.png";
    const version = target.map_version ? `${target.map_version}/` : "";
    return `/coco_output/${version}${imageId}/${target.class_id}.png`;
}

function overlayLabel(target) {
    const methods = {
        "hirescam-smoothed": "Smoothed HiResCAM",
        hirescam: "HiResCAM"
    };
    const method = methods[target?.map_version] ?? "Grad-CAM";
    return target ? `${method} overlay for ${target.category}` : `${method} overlay`;
}

function displayResults(score, target) {
    similarityScore.textContent =
        target ? `Similarity for “${target.category}”: ${score}%` : `Similarity score: ${score}%`;

    heatmapImage.src = uploadedRound
        ? uploadedRound.overlay
        : roundOverlayUrl(session.imageIds[session.index], target);
    heatmapImage.alt = overlayLabel(target);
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

    stopDrawing();
    const submittedRound = roundNumber;
    submitButton.disabled = true;
    clearButton.disabled = true;
    targetClass.disabled = true;
    nextButton.disabled = true;
    hideResults();

    try {
        let score;
        let predictions;
        let target;
        if (uploadedRound) {
            score = scoreUploadedSelection(uploadedRound.saliencyMask);
            predictions = uploadedRound.predictions;
            target = uploadedRound.target;
            showUploadResults(uploadedRound);
        } else {
            const imageId = session.imageIds[session.index];
            const selection = exportMask();
            if (session.mode === "coco") {
                predictions = session.cocoPredictions[imageId];
                target = predictions.find(item => item.class_id === session.targetClassId);
            }
            score = await calculateScore(selection, imageId, target);
            if (submittedRound !== roundNumber) return;
            predictions ??= await getPredictions(imageId);
            if (submittedRound !== roundNumber) return;
            session.rounds.push({ imageId, score, selection, predictions, target });
            updateSessionProgress();
        }
        showRoundResult(score, predictions, target);
    } catch (error) {
        if (submittedRound !== roundNumber) return;
        console.error("Submission failed:", error);
        similarityScore.textContent = "Could not calculate similarity score.";
    } finally {
        if (submittedRound === roundNumber) {
            const scored = !uploadedRound && Boolean(session.rounds[session.index]);
            submitButton.disabled = scored;
            clearButton.disabled = scored;
            targetClass.disabled = targetPicker.hidden || scored;
            nextButton.disabled = false;
        }
    }
}

function showRoundResult(score, predictions, target) {
    displayResults(score, target);
    displayPredictions(predictions, document.getElementById("predictions"));
    if (!uploadedRound) {
        nextButton.textContent = session.rounds.length === session.imageIds.length
            ? "Finish session"
            : "Next";
        nextButton.hidden = false;
    }
}

async function startSession(event) {
    event.preventDefault();
    const length = Number(sessionLength.value);
    const mode = sessionMode.value;
    if (session || uploadedRound || startSessionButton.disabled || ![5, 10, 20].includes(length)) return;

    let cocoPredictions;
    let imageIds;
    sessionStartStatus.textContent = "";
    if (mode === "coco") {
        startSessionButton.disabled = true;
        sessionMode.disabled = true;
        sessionLength.disabled = true;
        try {
            const response = await fetch("/api/coco/predictions");
            cocoPredictions = await response.json();
            if (!response.ok) throw new Error(cocoPredictions.error);
            imageIds = Object.keys(cocoPredictions).map(Number);
            if (length > imageIds.length) throw new Error("Too few COCO images for this session.");
        } catch (error) {
            sessionStartStatus.textContent = error.message || "Could not load COCO rounds.";
            return;
        } finally {
            startSessionButton.disabled = false;
            sessionMode.disabled = false;
            sessionLength.disabled = false;
        }
        if (uploadedRound) return;
    } else {
        imageIds = Array.from({ length: IMAGE_COUNT }, (_, index) => index + 1);
    }

    for (let index = imageIds.length - 1; index > 0; index--) {
        const other = Math.floor(Math.random() * (index + 1));
        [imageIds[index], imageIds[other]] = [imageIds[other], imageIds[index]];
    }

    session = {
        mode,
        cocoPredictions,
        targetClassId: null,
        imageIds: imageIds.slice(0, length),
        index: 0,
        rounds: [],
        pausedMask: null
    };
    loadImage();
}

function averageScore(rounds) {
    const total = rounds.reduce((sum, round) => sum + round.score, 0);
    return (total / rounds.length).toFixed(2);
}

function updateSessionProgress() {
    const completed = session.rounds.length;
    const total = session.imageIds.length;
    sessionCompleted.textContent = `${completed} of ${total} completed`;
    sessionMeter.max = total;
    sessionMeter.value = completed;
    sessionAverage.textContent = completed
        ? `Running average · ${averageScore(session.rounds)}%`
        : "Running average · —";
}

function getNextImage() {
    if (uploadedRound) {
        uploadedRound = null;
    } else if (!session?.rounds[session.index]) {
        return;
    } else if (session.rounds.length === session.imageIds.length) {
        const completedSession = {
            finishedAt: Date.now(),
            mode: session.mode,
            rounds: session.rounds.map(({ imageId, score, selection, target }) => ({
                imageId, score, selection, target
            }))
        };
        session = null;
        loadImage();
        logSession(completedSession);
        return;
    } else {
        session.index++;
        session.targetClassId = null;
    }

    loadImage();
}

function showSessionReview() {
    const completedRounds = selectedSession.rounds;
    closeRoundReview();
    sessionReview.hidden = false;
    let bestIndex = 0;
    let worstIndex = 0;
    roundScores.replaceChildren();

    completedRounds.forEach((round, index) => {
        if (round.score > completedRounds[bestIndex].score) bestIndex = index;
        if (round.score < completedRounds[worstIndex].score) worstIndex = index;

        const row = document.createElement("li");
        const button = document.createElement("button");
        const imageLabel = document.createElement("span");
        const scoreLabel = document.createElement("strong");
        button.type = "button";
        button.setAttribute("aria-controls", "roundReview");
        button.setAttribute("aria-pressed", "false");
        button.setAttribute("aria-label", `Review round ${index + 1}, image ${round.imageId}, ${round.score.toFixed(2)} percent`);
        imageLabel.textContent = round.target
            ? `Image ${round.imageId} · ${round.target.category}`
            : `Image ${round.imageId}`;
        scoreLabel.textContent = `${round.score.toFixed(2)}%`;
        button.append(imageLabel, scoreLabel);
        button.addEventListener("click", () => openRoundReview(index, button));
        row.appendChild(button);
        roundScores.appendChild(row);
    });

    document.getElementById("reviewAverage").textContent = `${averageScore(completedRounds)}%`;
    document.getElementById("reviewBest").textContent =
        `Round ${bestIndex + 1} · ${completedRounds[bestIndex].score.toFixed(2)}%`;
    document.getElementById("reviewWorst").textContent =
        `Round ${worstIndex + 1} · ${completedRounds[worstIndex].score.toFixed(2)}%`;
}

async function openRoundReview(index, button) {
    const round = selectedSession.rounds[index];
    const requestId = ++reviewRequest;
    const activeButton = roundScores.querySelector('[aria-pressed="true"]');
    if (activeButton) activeButton.setAttribute("aria-pressed", "false");
    button.setAttribute("aria-pressed", "true");

    roundReview.hidden = false;
    reviewComparison.hidden = true;
    reviewStatus.hidden = false;
    reviewStatus.textContent = "Loading round images…";
    roundReviewHeading.textContent =
        `Round ${index + 1} · Image ${round.imageId}${round.target ? ` · ${round.target.category}` : ""} · ${round.score.toFixed(2)}%`;
    roundReviewHeading.focus();
    reviewOriginal.src = IMAGE_PATH + round.imageId + ".jpg";
    reviewHeatmap.src = roundOverlayUrl(round.imageId, round.target);
    reviewHeatmap.alt = overlayLabel(round.target);
    reviewHeatmapCaption.textContent = reviewHeatmap.alt;
    reviewMask.style.maskImage = `url("${round.selection}")`;

    try {
        await Promise.all([reviewOriginal.decode(), reviewHeatmap.decode()]);
        if (requestId !== reviewRequest) return;
        reviewComparison.hidden = false;
        reviewStatus.hidden = true;
    } catch {
        if (requestId !== reviewRequest) return;
        reviewStatus.textContent = "Could not load the round images. Select the round to try again.";
    }
}

function closeRoundReview() {
    reviewRequest++;
    roundReview.hidden = true;
    reviewOriginal.removeAttribute("src");
    reviewHeatmap.removeAttribute("src");
    reviewMask.style.maskImage = "";
}

function openSessionHistory() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open("saliency-game", 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore("sessions", { autoIncrement: true });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function loadSessionHistory() {
    try {
        const database = await historyDatabase;
        const saved = await new Promise((resolve, reject) => {
            const request = database.transaction("sessions").objectStore("sessions").getAll();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        sessionHistory.push(...saved.reverse());
        updateHistoryPicker();
        if (!selectedSession && sessionHistory.length) selectHistorySession(0);
    } catch (error) {
        console.error("Could not load session history:", error);
        historyStorageError = true;
        updateHistoryPicker();
    }
}

async function logSession(completedSession) {
    sessionHistory.unshift(completedSession);
    updateHistoryPicker();
    selectHistorySession(0);
    showTab(resultsTab);
    reviewHeading.focus();

    await historyReady;
    try {
        const database = await historyDatabase;
        await new Promise((resolve, reject) => {
            const transaction = database.transaction("sessions", "readwrite");
            transaction.oncomplete = resolve;
            transaction.onabort = () => reject(transaction.error);
            transaction.objectStore("sessions").add(completedSession);
        });
    } catch (error) {
        console.error("Could not save session history:", error);
        historyStorageError = true;
        updateHistoryPicker();
    }
}

function updateHistoryPicker() {
    historyPicker.hidden = sessionHistory.length === 0;
    historyStatus.hidden = sessionHistory.length > 0 && !historyStorageError;
    historyStatus.textContent = sessionHistory.length
        ? "Browser storage is unavailable. Some sessions may only be available on this page."
        : "No sessions have been logged yet.";

    historySelect.replaceChildren();
    sessionHistory.forEach(({ finishedAt, mode, rounds }, index) => {
        const option = document.createElement("option");
        const date = new Date(finishedAt).toLocaleString();
        option.value = String(index);
        const model = mode === "coco" ? "COCO" : "ImageNet";
        option.textContent = `${date} · ${model} · ${rounds.length} images · ${averageScore(rounds)}%`;
        historySelect.appendChild(option);
    });
    if (selectedSession) historySelect.value = String(sessionHistory.indexOf(selectedSession));
}

function selectHistorySession(index) {
    selectedSession = sessionHistory[index];
    historySelect.value = String(index);
    showSessionReview();
}

function showTab(tab) {
    for (const item of tabs) {
        const active = item === tab;
        const panel = document.getElementById(item.getAttribute("aria-controls"));
        panel.hidden = !active;
        item.setAttribute("aria-selected", String(active));
        item.tabIndex = active ? 0 : -1;
    }
    tab.focus();
}

function showUploadResults(upload) {
    document.getElementById("uploadOriginal").src = upload.original;
    const overlay = document.getElementById("uploadOverlay");
    overlay.src = upload.overlay;
    overlay.alt = overlayLabel(upload.target);
    document.getElementById("uploadOverlayCaption").textContent = overlay.alt;
    const model = upload.model === "coco" ? "COCO" : "ImageNet";
    document.getElementById("uploadResultsHeading").textContent = `${model} analysis results`;
    displayPredictions(upload.predictions, document.getElementById("uploadPredictions"));
    uploadResults.hidden = false;
    uploadStatus.textContent = "Analysis complete.";
}

async function submitUpload(event) {
    event.preventDefault();
    if (analyzeButton.disabled) return;

    const formData = new FormData(uploadForm);
    analyzeButton.disabled = true;
    uploadModel.disabled = true;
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

        if (session && !uploadedRound && !canvas.hidden) {
            session.pausedMask = maskContext.getImageData(
                0, 0, maskCanvas.width, maskCanvas.height
            );
        }

        if (latestUpload) URL.revokeObjectURL(latestUpload.original);
        latestUpload = { ...result, original: originalUrl };
        if (result.model === "coco") {
            latestUpload.target = { ...result.predictions[0], map_version: result.map_version };
        }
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
        uploadModel.disabled = false;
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
sessionForm.addEventListener("submit", startSession);
sessionMode.addEventListener("change", () => { sessionStartStatus.textContent = ""; });
targetClass.addEventListener("change", changeCocoTarget);
historySelect.addEventListener("change", () => selectHistorySession(Number(historySelect.value)));

for (const [index, tab] of tabs.entries()) {
    tab.addEventListener("click", () => showTab(tab));
    tab.addEventListener("keydown", (event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            const direction = event.key === "ArrowRight" ? 1 : -1;
            showTab(tabs[(index + direction + tabs.length) % tabs.length]);
        }
    });
}

/* 
   10. INITIALIZATION
*/

loadImage();
const historyDatabase = openSessionHistory();
const historyReady = loadSessionHistory();
