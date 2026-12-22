/*
 * Handle the upload form and show the photo and model overlay after a practice guess.
 * main.js calls createUploads() and passes its showResults() function to game.js.
 * This module uses shared.js to send the photo to saliency_game/uploads.py.
 */

import { analyzeUpload, displayPredictions, loadPhoto, overlayLabel, setPracticeImageRatio } from "./shared.js";

/*
 * Connect the upload form to the analysis endpoint and results panel.
 * Call onUploadReady() with the loaded photo and model output when analysis succeeds.
 */
export function createUploads(onUploadReady) {
    const form = document.getElementById("uploadForm");
    const model = document.getElementById("uploadModel");
    const analyze = document.getElementById("analyzeButton");
    const status = document.getElementById("uploadStatus");
    const results = document.getElementById("uploadResults");
    const original = document.getElementById("uploadOriginal");
    const overlay = document.getElementById("uploadOverlay");
    const predictions = document.getElementById("uploadPredictions");
    const caption = document.getElementById("uploadOverlayCaption");
    const heading = document.getElementById("uploadResultsHeading");

    /*
     * Show the submitted practice photo, model overlay, and prediction list.
     * Keep the two images at the same aspect ratio and update the status text.
     */
    function showResults(upload) {
        setPracticeImageRatio(results, upload.photo);
        original.src = upload.original;
        overlay.src = upload.overlay;
        overlay.alt = overlayLabel(upload.target);
        caption.textContent = overlay.alt;
        heading.textContent = upload.model === "coco" ? "COCO analysis results" : "ImageNet analysis results";
        displayPredictions(upload.predictions, predictions);
        results.hidden = false;
        status.textContent = "Analysis complete.";
    }

    /*
     * Send the selected photo and model to Flask and prepare the returned practice data.
     * Show processing or error messages and let main.js open the Guess tab when ready.
     */
    async function submit(event) {
        event.preventDefault();
        if (analyze.disabled) return;
        // Read the form before disabling the model selector. A disabled field is omitted from FormData.
        const formData = new FormData(form);
        analyze.disabled = model.disabled = true;
        status.textContent = "Analyzing image…";

        try {
            const result = await analyzeUpload(formData);
            const photo = await loadPhoto(result.original);
            // An uploaded COCO round uses the first prediction as its fixed target.
            // An ImageNet practice round uses the general prompt.
            // Its Grad-CAM map already explains the top class.
            const target = result.model === "coco"
                ? { ...result.predictions[0], map_version: result.map_version }
                : null;
            results.hidden = true;
            original.removeAttribute("src");
            overlay.removeAttribute("src");
            predictions.replaceChildren();
            status.textContent = "Image ready. Submit your guess to see the results.";
            onUploadReady({ ...result, photo, target });
        } catch (error) {
            status.textContent = error.message || "Could not analyze the image.";
        } finally {
            analyze.disabled = model.disabled = false;
        }
    }

    form.addEventListener("submit", submit);
    return { showResults };
}
