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

export function roundOverlayUrl(imageId, target) {
    if (!target) return `/resnet_output/image_${imageId}_overlay.png`;
    const version = target.map_version ? `${target.map_version}/` : "";
    return `/coco_output/${version}${imageId}/${target.class_id}.png`;
}

export function overlayLabel(target) {
    const methods = {
        "hirescam-smoothed": "Smoothed HiResCAM",
        hirescam: "HiResCAM"
    };
    const method = methods[target?.map_version] ?? "Grad-CAM";
    return target ? `${method} overlay for ${target.category}` : `${method} overlay`;
}

export function setPracticeImageRatio(container, photo) {
    container.style.setProperty("--practice-image-ratio", photo.naturalWidth / photo.naturalHeight);
}

export function averageScore(rounds) {
    const total = rounds.reduce((sum, round) => sum + round.score, 0);
    return (total / rounds.length).toFixed(2);
}
