/*
 * Handle the upload form and show the photo and model overlay after a practice guess.
 * main.js calls createUploads() and passes its showResults() function to game.js.
 * This module uses shared.js to send the photo to saliency_game/uploads.py.
 */

import { analyzeUpload, displayPredictions, loadPhoto, overlayLabel, setPracticeImageRatio } from "./shared.js";
import { chooseLanguage, localize, localizeText, localizedError } from "./language.js";

/*
 * Connect the upload form to the analysis endpoint and results panel.
 * Call onUploadReady() with the loaded photo and model output when analysis succeeds.
 */
export function createUploads(onUploadReady) {
    const form = document.getElementById("uploadForm");
    const model = document.getElementById("uploadModel");
    const file = document.getElementById("uploadFile");
    const chooseFile = document.getElementById("chooseUploadFile");
    const filename = document.getElementById("uploadFilename");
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
        localize(overlay, () => { overlay.alt = overlayLabel(upload.target); });
        localizeText(caption, () => overlayLabel(upload.target));
        const modelName = upload.model === "coco" ? "COCO" : "ImageNet";
        localizeText(heading, () => chooseLanguage(`${modelName} analīzes rezultāti`, `${modelName} analysis results`));
        displayPredictions(upload.predictions, predictions);
        results.hidden = false;
        localizeText(status, () => chooseLanguage("Analīze pabeigta.", "Analysis complete."));
    }

    /*
     * Send the selected photo and model to Flask and prepare the returned practice data.
     * Show processing or error messages and let main.js open the Guess tab when ready.
     */
    async function submit(event) {
        event.preventDefault();
        if (analyze.disabled) return;
        if (!file.files.length) {
            localizeText(status, () => chooseLanguage("Izvēlies augšupielādējamo attēlu.", "Choose an image to upload."));
            chooseFile.focus();
            return;
        }
        // Read the form before disabling the model selector. A disabled field is omitted from FormData.
        const formData = new FormData(form);
        analyze.disabled = model.disabled = chooseFile.disabled = true;
        localizeText(status, () => chooseLanguage("Analizē attēlu…", "Analyzing image…"));

        try {
            const result = await analyzeUpload(formData);
            const photo = await loadPhoto(result.original).catch(() => {
                throw localizedError(() => chooseLanguage(
                    "Neizdevās atvērt analizēto attēlu.", "Could not open the analyzed image."
                ));
            });
            // An uploaded COCO round uses the first prediction as its fixed target.
            // game.js shows ImageNet's ranked predictions instead of a class picker.
            const target = result.model === "coco"
                ? { ...result.predictions[0], map_version: result.map_version }
                : null;
            results.hidden = true;
            original.removeAttribute("src");
            overlay.removeAttribute("src");
            localizeText(predictions, "");
            localizeText(status, () => chooseLanguage(
                "Attēls ir gatavs. Iesniedz minējumu, lai redzētu rezultātus.",
                "Image ready. Submit your guess to see the results."
            ));
            onUploadReady({ ...result, photo, target });
        } catch (error) {
            localizeText(status, error.localizedMessage ?? (() => chooseLanguage(
                "Neizdevās analizēt attēlu.", "Could not analyze the image."
            )));
        } finally {
            analyze.disabled = model.disabled = chooseFile.disabled = false;
        }
    }

    // Keep the visible file button in the selected language and use the native picker to select the file.
    const selectedFilename = () => file.files[0]?.name ?? chooseLanguage("Fails nav izvēlēts", "No file selected");
    chooseFile.addEventListener("click", () => file.click());
    file.addEventListener("change", () => {
        localizeText(status, "");
        localizeText(filename, selectedFilename);
    });
    localizeText(filename, selectedFilename);
    form.addEventListener("submit", submit);
    return { showResults };
}
