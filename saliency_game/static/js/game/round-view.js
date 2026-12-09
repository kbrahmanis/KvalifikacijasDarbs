import { displayPredictions, overlayLabel, setPracticeImageRatio } from "../presentation.js";
import { createDrawing } from "./drawing.js";

export function createRoundView({ onSubmit, onNext, onTargetChange }) {
    const canvas = document.getElementById("imageCanvas");
    const board = document.getElementById("guessBoard");
    const label = document.getElementById("roundLabel");
    const instructions = document.getElementById("guessInstructions");
    const defaultInstruction = instructions.textContent.trim();
    const picker = document.getElementById("targetPicker");
    const classes = document.getElementById("targetClass");
    const prompt = document.getElementById("targetPrompt");
    const clear = document.getElementById("clearButton");
    const submit = document.getElementById("submitButton");
    const next = document.getElementById("nextButton");
    const overlay = document.getElementById("imageHeatmap");
    const message = document.getElementById("similarityScore");
    const results = document.getElementById("results");
    const drawing = createDrawing(canvas);

    function hideResult() {
        overlay.hidden = true;
        overlay.removeAttribute("src");
        message.textContent = "";
        results.hidden = true;
    }

    function reset() {
        setGuessEnabled(false);
        canvas.hidden = true;
        board.hidden = true;
        label.textContent = "";
        instructions.hidden = true;
        picker.hidden = true;
        next.hidden = true;
        next.disabled = false;
        hideResult();
    }

    function setPrompt(target) {
        prompt.textContent = `Mark the area you think contributed most to the prediction “${target.category}”.`;
    }

    function prepare({ roundLabel, predictions, target, returnLabel }) {
        board.classList.toggle("practice-image-group", Boolean(returnLabel));
        board.hidden = false;
        label.textContent = roundLabel;
        picker.hidden = !predictions;
        instructions.hidden = Boolean(predictions);
        instructions.textContent = returnLabel && target
            ? `Mark the area you think contributed most to the prediction “${target.category}”.`
            : defaultInstruction;
        if (predictions) {
            classes.replaceChildren();
            predictions.forEach((prediction, index) => {
                const option = document.createElement("option");
                option.value = String(prediction.class_id);
                option.textContent = index === 0
                    ? `${prediction.category} (top prediction)`
                    : prediction.category;
                classes.appendChild(option);
            });
            classes.value = String(target.class_id);
            setPrompt(target);
        }
        if (returnLabel) showNext(returnLabel);
    }

    function showNext(text) {
        next.textContent = text;
        next.hidden = false;
    }

    function showImage(photo, selection) {
        const practice = board.classList.contains("practice-image-group");
        if (practice) setPracticeImageRatio(board, photo);
        drawing.setImage(photo, selection, practice ? 480 : 0);
        canvas.hidden = false;
    }

    function setGuessEnabled(enabled) {
        drawing.setEnabled(enabled);
        clear.disabled = !enabled;
        submit.disabled = !enabled;
        classes.disabled = !enabled || picker.hidden;
    }

    function setSubmitting(submitting) {
        next.disabled = submitting;
        if (submitting) {
            setGuessEnabled(false);
            hideResult();
        }
    }

    function showResult({ score, predictions, target }, overlayUrl, nextLabel) {
        message.textContent = target
            ? `Similarity for “${target.category}”: ${score}%`
            : `Similarity score: ${score}%`;
        overlay.src = overlayUrl;
        overlay.alt = overlayLabel(target);
        overlay.hidden = false;
        displayPredictions(predictions, document.getElementById("predictions"));
        results.hidden = false;
        if (nextLabel) showNext(nextLabel);
    }

    function showError(text) {
        message.textContent = text;
    }

    clear.addEventListener("click", () => {
        drawing.clear();
        hideResult();
    });
    submit.addEventListener("click", () => {
        if (!submit.disabled) onSubmit();
    });
    next.addEventListener("click", () => {
        if (!next.disabled) onNext();
    });
    classes.addEventListener("change", () => {
        if (classes.disabled) return;
        drawing.clear();
        hideResult();
        setPrompt(onTargetChange(Number(classes.value)));
    });

    return {
        reset, prepare, showImage, showResult, showError, setGuessEnabled, setSubmitting,
        captureMask: () => canvas.hidden ? null : drawing.snapshot(),
        exportMask: drawing.exportMask,
        scoreUpload: drawing.scoreUploadedSelection
    };
}
