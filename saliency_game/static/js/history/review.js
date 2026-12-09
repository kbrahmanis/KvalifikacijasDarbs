import { originalImageUrl } from "../api.js";
import { averageScore, overlayLabel, roundOverlayUrl } from "../presentation.js";

const sessionReview = document.getElementById("sessionReview");
const roundScores = document.getElementById("roundScores");
const roundReview = document.getElementById("roundReview");
const roundReviewHeading = document.getElementById("roundReviewHeading");
const reviewOriginal = document.getElementById("reviewOriginal");
const reviewHeatmap = document.getElementById("reviewHeatmap");
const reviewHeatmapCaption = document.getElementById("reviewHeatmapCaption");
const reviewMask = document.getElementById("reviewMask");
const reviewStatus = document.getElementById("reviewStatus");
const reviewComparison = document.getElementById("reviewComparison");
let reviewRequest = 0;

export function showSessionReview(completedRounds) {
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
        button.addEventListener("click", () => openRoundReview(round, index, button));
        row.appendChild(button);
        roundScores.appendChild(row);
    });

    document.getElementById("reviewAverage").textContent = `${averageScore(completedRounds)}%`;
    document.getElementById("reviewBest").textContent =
        `Round ${bestIndex + 1} · ${completedRounds[bestIndex].score.toFixed(2)}%`;
    document.getElementById("reviewWorst").textContent =
        `Round ${worstIndex + 1} · ${completedRounds[worstIndex].score.toFixed(2)}%`;
}

async function openRoundReview(round, index, button) {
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
    reviewOriginal.src = originalImageUrl(round.imageId);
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
