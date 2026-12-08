import { analyzeUpload, loadPhoto } from "./api.js";
import { displayPredictions, overlayLabel } from "./presentation.js";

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
    let originalUrl;

    function showResults(upload) {
        original.src = upload.original;
        overlay.src = upload.overlay;
        overlay.alt = overlayLabel(upload.target);
        caption.textContent = overlay.alt;
        heading.textContent = upload.model === "coco" ? "COCO analysis results" : "ImageNet analysis results";
        displayPredictions(upload.predictions, predictions);
        results.hidden = false;
        status.textContent = "Analysis complete.";
    }

    async function submit(event) {
        event.preventDefault();
        if (analyze.disabled) return;
        const formData = new FormData(form);
        analyze.disabled = model.disabled = true;
        status.textContent = "Analyzing image…";

        let nextUrl;
        try {
            const result = await analyzeUpload(formData);
            nextUrl = URL.createObjectURL(formData.get("image"));
            const photo = await loadPhoto(nextUrl);
            const target = result.model === "coco"
                ? { ...result.predictions[0], map_version: result.map_version }
                : null;
            if (originalUrl) URL.revokeObjectURL(originalUrl);
            originalUrl = nextUrl;
            results.hidden = true;
            original.removeAttribute("src");
            overlay.removeAttribute("src");
            predictions.replaceChildren();
            status.textContent = "Image ready. Submit your guess to see the results.";
            onUploadReady({ ...result, original: originalUrl, photo, target });
        } catch (error) {
            if (nextUrl) URL.revokeObjectURL(nextUrl);
            status.textContent = error.message || "Could not analyze the image.";
        } finally {
            analyze.disabled = model.disabled = false;
        }
    }

    form.addEventListener("submit", submit);
    return { showResults };
}
