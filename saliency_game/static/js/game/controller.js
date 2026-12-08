import { calculateScore, getCocoCatalog, getPredictions, loadPhoto, originalImageUrl } from "../api.js";
import { averageScore, roundOverlayUrl } from "../presentation.js";
import { createRoundView } from "./round-view.js";

const IMAGENET_IMAGE_COUNT = 50;

export function createGame({ onSessionCompleted, onPracticeScored }) {
    const form = document.getElementById("sessionForm");
    const modePicker = document.getElementById("sessionMode");
    const lengthPicker = document.getElementById("sessionLength");
    const start = document.getElementById("startSessionButton");
    const startStatus = document.getElementById("sessionStartStatus");
    const progress = document.getElementById("sessionProgress");
    const completedLabel = document.getElementById("sessionCompleted");
    const meter = document.getElementById("sessionMeter");
    const average = document.getElementById("sessionAverage");
    let session = null;
    let practice = null;
    let roundVersion = 0;
    const view = createRoundView({
        onSubmit: submitGuess,
        onNext: nextRound,
        onTargetChange: selectTarget
    });

    function selectTarget(classId) {
        session.target = session.catalog[session.imageIds[session.index]]
            .find(prediction => prediction.class_id === classId);
        return session.target;
    }

    async function startSession(event) {
        event.preventDefault();
        const length = Number(lengthPicker.value);
        const mode = modePicker.value;
        if (session || practice || start.disabled || ![5, 10, 20].includes(length)) return;

        startStatus.textContent = "";
        let catalog;
        let imageIds;
        if (mode === "coco") {
            start.disabled = modePicker.disabled = lengthPicker.disabled = true;
            try {
                catalog = await getCocoCatalog();
                imageIds = Object.keys(catalog).map(Number);
                if (length > imageIds.length) throw new Error("Too few COCO images for this session.");
            } catch (error) {
                startStatus.textContent = error.message || "Could not load COCO rounds.";
                return;
            } finally {
                start.disabled = modePicker.disabled = lengthPicker.disabled = false;
            }
            if (practice) return;
        } else {
            imageIds = Array.from({ length: IMAGENET_IMAGE_COUNT }, (_, index) => index + 1);
        }

        for (let index = imageIds.length - 1; index > 0; index--) {
            const other = Math.floor(Math.random() * (index + 1));
            [imageIds[index], imageIds[other]] = [imageIds[other], imageIds[index]];
        }
        session = { mode, catalog, imageIds: imageIds.slice(0, length), index: 0, rounds: [] };
        renderRound();
    }

    function updateProgress() {
        const completed = session.rounds.length;
        const total = session.imageIds.length;
        completedLabel.textContent = `${completed} of ${total} completed`;
        meter.max = total;
        meter.value = completed;
        average.textContent = completed
            ? `Running average · ${averageScore(session.rounds)}%`
            : "Running average · —";
    }

    async function renderRound() {
        const version = ++roundVersion;
        view.reset();
        form.hidden = Boolean(practice || session);
        progress.hidden = !session || Boolean(practice);
        if (practice) {
            const model = practice.model === "coco" ? "COCO" : "ImageNet";
            view.prepare({
                roundLabel: `Practice round · ${model} · Your uploaded image`,
                target: practice.target,
                returnLabel: session ? "Resume session" : "Back to sessions"
            });
            view.showImage(practice.photo, null, 1200);
            view.setGuessEnabled(true);
            return;
        }
        if (!session) return;

        const imageId = session.imageIds[session.index];
        const predictions = session.catalog?.[imageId];
        session.target ??= predictions?.[0];
        updateProgress();
        view.prepare({
            roundLabel: `Round ${session.index + 1} of ${session.imageIds.length}`,
            predictions,
            target: session.target
        });
        try {
            const photo = await loadPhoto(originalImageUrl(imageId));
            if (version !== roundVersion) return;
            view.showImage(photo, session.pausedMask);
            session.pausedMask = null;
            const result = session.rounds[session.index];
            view.setGuessEnabled(!result);
            if (result) showSessionResult(result);
        } catch {
            if (version === roundVersion) view.showError("Could not load the image for this round.");
        }
    }

    function showSessionResult(result) {
        const last = session.rounds.length === session.imageIds.length;
        view.showResult(result, roundOverlayUrl(result.imageId, result.target), last ? "Finish session" : "Next");
    }

    async function submitGuess() {
        const version = roundVersion;
        view.setSubmitting(true);
        try {
            if (practice) {
                const score = view.scoreUpload(practice.saliencyMask);
                view.showResult({ score, predictions: practice.predictions, target: practice.target }, practice.overlay);
                onPracticeScored(practice);
                return;
            }
            const imageId = session.imageIds[session.index];
            const target = session.target;
            const selection = view.exportMask();
            const score = await calculateScore(selection, imageId, target);
            if (version !== roundVersion) return;
            const predictions = session.catalog?.[imageId] ?? await getPredictions(imageId);
            if (version !== roundVersion) return;
            const result = { imageId, score, selection, predictions, target };
            session.rounds.push(result);
            updateProgress();
            showSessionResult(result);
        } catch (error) {
            if (version !== roundVersion) return;
            console.error("Submission failed:", error);
            view.showError("Could not calculate similarity score.");
        } finally {
            if (version === roundVersion) {
                view.setSubmitting(false);
                view.setGuessEnabled(Boolean(practice) || !session.rounds[session.index]);
            }
        }
    }

    function nextRound() {
        if (practice) {
            practice = null;
        } else if (!session?.rounds[session.index]) {
            return;
        } else if (session.rounds.length === session.imageIds.length) {
            const completed = {
                finishedAt: Date.now(),
                mode: session.mode,
                rounds: session.rounds.map(({ imageId, score, selection, target }) => ({
                    imageId, score, selection, target
                }))
            };
            session = null;
            renderRound();
            onSessionCompleted(completed);
            return;
        } else {
            session.index++;
            session.target = null;
        }
        renderRound();
    }

    function startPractice(upload) {
        if (session && !practice) {
            session.pausedMask = view.captureMask() ?? session.pausedMask;
        }
        practice = upload;
        renderRound();
    }

    form.addEventListener("submit", startSession);
    modePicker.addEventListener("change", () => { startStatus.textContent = ""; });
    renderRound();
    return { startPractice };
}
