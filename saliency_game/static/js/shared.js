/*
 * Provide common API requests, image URLs, and display helpers for the browser.
 * game.js, history.js, and uploads.js import the parts they share.
 */

/*
 * Fetch a URL and return its parsed JSON response.
 * Turn a failed request into an error with the server message or the supplied fallback.
 */
async function requestJson(url, options, fallback) {
    const response = await fetch(url, options);
    /*
     * Use a null value if the body cannot be parsed as JSON.
     * The following check then uses the caller's fallback when no server error message is available.
     */
    const data = await response.json().catch(() => null);
    if (!response.ok || data === null) {
        throw new Error(data?.error || fallback);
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
    return requestJson("/api/coco/predictions", undefined, "Could not load COCO rounds.");
}

/*
 * Request the saved ImageNet predictions for one quiz image.
 * The game displays them after the guess has been scored.
 */
export function getPredictions(imageId) {
    return requestJson(`/api/predictions/image_${imageId}.jpg`, undefined, "Failed to load predictions.");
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
    }, "Comparison failed.");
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
    }, "Could not analyze the image.");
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
    // Remove previous results
    container.replaceChildren();

    for (const prediction of predictions) {
        const item = document.createElement("p");

        item.textContent =
            `${prediction.category}: ${prediction.confidence.toFixed(2)}%`;

        container.appendChild(item);
    }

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
        "hirescam-smoothed": "Smoothed HiResCAM",
        hirescam: "HiResCAM"
    };
    const method = methods[target?.map_version] ?? "Grad-CAM";
    return target ? `${method} overlay for ${target.category}` : `${method} overlay`;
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
 * Return text with two decimal places for the progress and history displays.
 */
export function averageScore(rounds) {
    /*
     * Start the running sum at zero and add one score per round.
     * The result becomes the numerator of the average.
     */
    const total = rounds.reduce((sum, round) => sum + round.score, 0);
    return (total / rounds.length).toFixed(2);
}
