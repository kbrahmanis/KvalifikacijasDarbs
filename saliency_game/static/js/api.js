async function requestJson(url, options, fallback) {
    const response = await fetch(url, options);
    const data = await response.json().catch(() => null);
    if (!response.ok || data === null) {
        throw new Error(data?.error || fallback);
    }
    return data;
}

export function originalImageUrl(imageId) {
    return `/images/image_${imageId}.jpg`;
}

export function getCocoCatalog() {
    return requestJson("/api/coco/predictions", undefined, "Could not load COCO rounds.");
}

export function getPredictions(imageId) {
    return requestJson(`/api/predictions/image_${imageId}.jpg`, undefined, "Failed to load predictions.");
}

export async function calculateScore(mask, id, target) {
    const result = await requestJson("/api/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            mask,
            id,
            class_id: target?.class_id,
            map_version: target?.map_version
        })
    }, "Comparison failed.");
    return result.score;
}

export function analyzeUpload(formData) {
    return requestJson("/api/analyze-image", {
        method: "POST",
        body: formData
    }, "Could not analyze the image.");
}

export async function loadPhoto(url) {
    const photo = new Image();
    photo.src = url;
    await photo.decode();
    return photo;
}
