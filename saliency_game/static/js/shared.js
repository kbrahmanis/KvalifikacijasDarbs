/*
 * Provide common API requests, image URLs, and display helpers for the browser.
 * about.js, game.js, history.js, and uploads.js import the parts they share.
 */

import { cocoCategories, imagenetCategories } from "../data/categories-lv.js";
import { chooseLanguage, languageLocale, localize, localizedError } from "./language.js";

const percentOptions = {
    style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2
};
const percentFormats = {
    "lv-LV": new Intl.NumberFormat("lv-LV", percentOptions),
    "en-GB": new Intl.NumberFormat("en-GB", percentOptions)
};

/*
 * Translate a model's category for display. Show the original label if a new
 * category has not been added to the translation table yet.
 */
export function categoryLabel(category, model) {
    const categories = model === "coco" ? cocoCategories : imagenetCategories;
    const latvian = Object.hasOwn(categories, category) ? categories[category] : category;
    return chooseLanguage(latvian, category);
}

/*
 * COCO predictions carry a class ID. ImageNet predictions carry only a name and a score.
 * The display name is separate from the category stored with the prediction.
 */
export function predictionLabel(prediction) {
    const model = prediction.class_id == null ? "imagenet" : "coco";
    return categoryLabel(prediction.category, model);
}

/*
 * Format a score already expressed on a 0–100 scale for the current language.
 */
export function formatPercent(score) {
    return percentFormats[languageLocale()].format(score / 100);
}

/*
 * Fetch a URL and return its parsed JSON response.
 * Turn a failed request into an error with the server message or the supplied fallback.
 */
async function requestJson(url, options, fallback) {
    const response = await fetch(url, options).catch(() => {
        throw localizedError(fallback);
    });
    /*
     * Use a null value if the body cannot be parsed as JSON.
     * The following check then uses the caller's fallback when no server error message is available.
     */
    const data = await response.json().catch(() => null);
    if (!response.ok || data === null) {
        throw localizedError(() => chooseLanguage(data?.error, data?.error_en) || fallback());
    }
    return data;
}

/*
 * Build the Flask URL for an original quiz photo.
 * Both the guessing board and the round review use this path.
 */
export function originalImageUrl(imageId) {
    return `/images/image_${imageId}.jpg`;
}

/*
 * Request the stored COCO predictions for all playable images.
 * The game uses that catalog to choose images and populate each class dropdown.
 */
export function getCocoCatalog() {
    return requestJson("/api/coco/predictions", undefined,
        () => chooseLanguage("Neizdevās ielādēt COCO kārtas.", "Could not load COCO rounds."));
}

/*
 * Request lightweight summaries for the current browser's completed sessions.
 */
export function getGameSessions() {
    return requestJson("/api/sessions", undefined,
        () => chooseLanguage("Neizdevās ielādēt sesiju vēsturi.", "Could not load session history."));
}

/*
 * Load the scores and drawings only for the session the player opens.
 */
export function getGameRounds(id) {
    return requestJson(`/api/sessions/${encodeURIComponent(id)}`, undefined,
        () => chooseLanguage("Neizdevās ielādēt sesijas kārtas.", "Could not load the session rounds."));
}

/*
 * Send a completed game to Flask using the browser's guest cookie.
 */
export function saveCompletedSession(completed) {
    return requestJson("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(completed)
    }, () => chooseLanguage("Neizdevās saglabāt sesiju.", "Could not save the session."));
}

/*
 * Request the saved ImageNet predictions for one quiz image.
 * The game displays them before the player draws a guess.
 */
export function getPredictions(imageId) {
    return requestJson(`/api/predictions/image_${imageId}.jpg`, undefined,
        () => chooseLanguage("Neizdevās ielādēt prognozes.", "Could not load predictions."));
}

/*
 * Request a model's category list for the About tab.
 */
export function getCategories(url) {
    return requestJson(url, undefined,
        () => chooseLanguage("Neizdevās ielādēt kategoriju sarakstu.", "Could not load the category list."));
}

/*
 * Send a quiz selection to Flask and return its numeric similarity score.
 * Include the class ID and map version when the round has a COCO target.
 */
export async function calculateScore(mask, id, target) {
    const result = await requestJson("/api/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            mask,
            id,
            // For ImageNet, optional chaining produces undefined and JSON.stringify omits those fields.
            class_id: target?.class_id,
            map_version: target?.map_version
        })
    }, () => chooseLanguage("Neizdevās salīdzināt iezīmējumu ar siltumkarti.", "Could not compare the selection with the heatmap."));
    return result.score;
}

/*
 * Send the photo and chosen model to Flask as multipart form data.
 * Return the JSON needed to create the uploaded practice round.
 */
export function analyzeUpload(formData) {
    return requestJson("/api/analyze-image", {
        method: "POST",
        body: formData
    }, () => chooseLanguage("Neizdevās analizēt attēlu.", "Could not analyze the image."));
}

/*
 * Create an image element and wait for its pixels to decode.
 * The caller can then draw it or read its natural dimensions.
 */
export async function loadPhoto(url) {
    const photo = new Image();
    photo.src = url;
    await photo.decode();
    return photo;
}

/*
 * Replace the visible prediction list with the current labels and confidence values.
 * Set textContent so labels are displayed as text for each row.
 */
export function displayPredictions(predictions, container) {
    localize(container, () => {
        container.replaceChildren();
        for (const prediction of predictions) {
            const item = document.createElement("p");
            item.textContent = `${predictionLabel(prediction)}: ${formatPercent(prediction.confidence)}`;
            container.appendChild(item);
        }
    });
}

/*
 * Choose the overlay URL for either an ImageNet image or a specific COCO class.
 * Include the saved map version if present so the overlay matches the scored heatmap.
 */
export function roundOverlayUrl(imageId, target) {
    if (!target) return `/resnet_output/image_${imageId}_overlay.png`;
    const version = target.map_version ? `${target.map_version}/` : "";
    return `/coco_output/${version}${imageId}/${target.class_id}.png`;
}

/*
 * Build the description used for an overlay's caption or alternative text.
 * Choose the method name from the target's map version and include its category when available.
 */
export function overlayLabel(target) {
    const methods = {
        "hirescam-smoothed": chooseLanguage("Izlīdzināta HiResCAM", "Smoothed HiResCAM"),
        hirescam: "HiResCAM"
    };
    const method = methods[target?.map_version] ?? "Grad-CAM";
    const caption = chooseLanguage(`${method} siltumkarte`, `${method} heatmap`);
    return target ? `${caption} · ${predictionLabel(target)}` : caption;
}

/*
 * Write the photo's width-to-height ratio to the container as a CSS variable.
 * The practice styles use it to size the original and the overlay consistently.
 */
export function setPracticeImageRatio(container, photo) {
    container.style.setProperty("--practice-image-ratio", photo.naturalWidth / photo.naturalHeight);
}

/*
 * Add the round scores and divide by the number of rounds.
 * Return the mean on the same 0–100 scale as the individual scores.
 */
export function averageScore(rounds) {
    /*
     * Start the running sum at zero and add one score per round.
     * The result becomes the numerator of the average.
     */
    const total = rounds.reduce((sum, round) => sum + round.score, 0);
    return total / rounds.length;
}
