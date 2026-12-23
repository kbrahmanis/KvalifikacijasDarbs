/*
 * Load and save completed sessions through Flask and display the Results tab.
 * main.js calls createHistory() and connects logSession() to game.js. This file uses
 * shared.js to find original photos and the heatmap for each round's saved target.
 */

import {
    averageScore, formatPercent, getGameRounds, getGameSessions, originalImageUrl, overlayLabel,
    predictionLabel, roundOverlayUrl, saveCompletedSession
} from "./shared.js";
import { chooseLanguage, languageLocale, localize, localizeText } from "./language.js";

/*
 * Start loading the guest's history and connect the saved-session picker.
 * Return logSession() so main.js can connect the end of a quiz to the Results tab.
 */
export function createHistory(onSessionLogged) {
    const status = document.getElementById("historyStatus");
    const picker = document.getElementById("historyPicker");
    const select = document.getElementById("historySelect");
    const loadRetry = document.getElementById("historyLoadRetry");
    const saveNotice = document.getElementById("historySaveNotice");
    const saveStatus = document.getElementById("historySaveStatus");
    const saveRetry = document.getElementById("historySaveRetry");
    const sessions = new Map();
    let selectedId = null;
    let detailRequest = 0;
    let retryLoad = null;

    function showHistoryStatus(message, retry = null) {
        status.hidden = !message;
        localizeText(status, message ?? "");
        retryLoad = retry;
        loadRetry.hidden = !retry;
    }

    function showSaveStatus() {
        const selected = sessions.get(selectedId);
        const message = selected?.saving
            ? () => chooseLanguage("Saglabā sesiju…", "Saving session…")
            : selected?.saveError;
        saveNotice.hidden = !message;
        saveRetry.hidden = !selected?.saveError;
        localizeText(saveStatus, message ?? "");
    }

    /*
     * Load the saved summaries and select the newest session on page load.
     * Keep any sessions completed while the list was loading.
     */
    async function loadHistory() {
        showHistoryStatus(() => chooseLanguage("Ielādē sesiju vēsturi…", "Loading session history…"));
        try {
            for (const saved of await getGameSessions()) {
                if (!sessions.has(saved.id)) sessions.set(saved.id, saved);
            }
            const newest = updatePicker();
            if (selectedId) return;
            if (newest) {
                selectSession(newest);
            } else {
                showHistoryStatus(() =>
                    chooseLanguage("Vēl nav saglabāta neviena sesija.", "No sessions have been logged yet."));
            }
        } catch (error) {
            if (selectedId) return;
            showHistoryStatus(error.localizedMessage, loadHistory);
        }
    }

    /*
     * Refresh the session chooser with each session's date, mode, size, and average.
     * Return the newest session ID for the initial selection.
     */
    function updatePicker() {
        const ordered = [...sessions.values()].sort((a, b) => new Date(b.finishedAt) - new Date(a.finishedAt));
        picker.hidden = ordered.length === 0;
        select.replaceChildren();
        for (const { id, finishedAt, mode, roundCount, averageScore } of ordered) {
            const option = document.createElement("option");
            const model = mode === "coco" ? "COCO" : "ImageNet";
            option.value = id;
            localizeText(option, () => {
                const date = new Date(finishedAt).toLocaleString(languageLocale());
                const count = chooseLanguage(`${roundCount} attēli`, `${roundCount} images`);
                return `${date} · ${model} · ${count} · ${formatPercent(averageScore)}`;
            });
            select.appendChild(option);
        }
        if (selectedId) select.value = selectedId;
        return ordered[0]?.id;
    }

    /*
     * Open the chosen session and ignore a response for an older selection.
     * A session waiting to save can be viewed using the just-completed rounds.
     */
    async function selectSession(id) {
        const selected = sessions.get(id);
        if (!selected) return;
        const version = ++detailRequest;
        selectedId = id;
        select.value = id;
        showSaveStatus();
        if (selected.completed) {
            showHistoryStatus(null);
            showSessionReview(selected.completed.rounds);
            return;
        }

        closeRoundReview();
        sessionReview.hidden = true;
        showHistoryStatus(() => chooseLanguage("Ielādē sesijas kārtas…", "Loading session rounds…"));
        try {
            const rounds = await getGameRounds(id);
            if (version !== detailRequest) return;
            showHistoryStatus(null);
            showSessionReview(rounds);
        } catch (error) {
            if (version !== detailRequest) return;
            showHistoryStatus(error.localizedMessage, () => selectSession(id));
        }
    }

    /*
     * Show a newly finished session immediately and save it in the background.
     */
    function logSession(completed) {
        const entry = {
            id: completed.id,
            finishedAt: completed.finishedAt,
            mode: completed.mode,
            roundCount: completed.rounds.length,
            averageScore: averageScore(completed.rounds),
            completed
        };
        sessions.set(entry.id, entry);
        updatePicker();
        selectSession(entry.id);
        onSessionLogged();
        persistSession(entry);
    }

    /*
     * Keep a failed save in memory so the player can retry using the same ID.
     */
    async function persistSession(entry) {
        entry.saving = true;
        entry.saveError = null;
        showSaveStatus();
        try {
            await saveCompletedSession(entry.completed);
            delete entry.completed;
        } catch (error) {
            entry.saveError = error.localizedMessage;
        } finally {
            entry.saving = false;
            showSaveStatus();
        }
    }

    select.addEventListener("change", () => selectSession(select.value));
    loadRetry.addEventListener("click", () => retryLoad?.());
    saveRetry.addEventListener("click", () => {
        const selected = sessions.get(selectedId);
        if (selected?.completed && !selected.saving) persistSession(selected);
    });
    loadHistory();
    return { logSession };
}

// Render the stored scores and masks in the Results tab.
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

/*
 * Build the completed session's per-round list and calculate its summary.
 * Close the previous comparison before showing the new session's average, best, and worst rounds.
 */
function showSessionReview(completedRounds) {
    closeRoundReview();
    sessionReview.hidden = false;
    let bestIndex = 0;
    let worstIndex = 0;
    roundScores.replaceChildren();

    /*
     * Create a review button for each round while tracking the best and worst scores.
     * Carry the saved class and score into the visible labels.
     */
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
        localize(button, () => {
            const score = formatPercent(round.score);
            button.setAttribute("aria-label", chooseLanguage(
                `Apskatīt ${index + 1}. kārtu, attēls Nr. ${round.imageId}, līdzība ${score}`,
                `Review round ${index + 1}, image ${round.imageId}, similarity ${score}`
            ));
        });
        localizeText(imageLabel, () => reviewImageLabel(round));
        localizeText(scoreLabel, () => formatPercent(round.score));
        button.append(imageLabel, scoreLabel);
        /*
         * Open this specific round when its review button is clicked.
         * Pass the button so the selected review can be highlighted.
         */
        button.addEventListener("click", () => openRoundReview(round, index, button));
        row.appendChild(button);
        roundScores.appendChild(row);
    });

    localizeText(document.getElementById("reviewAverage"), () => formatPercent(averageScore(completedRounds)));
    localizeText(document.getElementById("reviewBest"), () =>
        `${roundLabel(bestIndex)} · ${formatPercent(completedRounds[bestIndex].score)}`);
    localizeText(document.getElementById("reviewWorst"), () =>
        `${roundLabel(worstIndex)} · ${formatPercent(completedRounds[worstIndex].score)}`);
}

/*
 * Describe a round using the image number and the chosen category, when available.
 */
function reviewImageLabel(round) {
    const image = chooseLanguage(`Attēls Nr. ${round.imageId}`, `Image ${round.imageId}`);
    return round.target ? `${image} · ${predictionLabel(round.target)}` : image;
}

function roundLabel(index) {
    return chooseLanguage(`${index + 1}. kārta`, `Round ${index + 1}`);
}

/*
 * Load and show the original photo, the player's saved selection, and the model overlay.
 * Use the saved class and heatmap version to retrieve the same overlay that the player saw.
 */
async function openRoundReview(round, index, button) {
    // Give each image load its own ID so an older click cannot overwrite a newer review.
    const requestId = ++reviewRequest;
    const activeButton = roundScores.querySelector('[aria-pressed="true"]');
    if (activeButton) activeButton.setAttribute("aria-pressed", "false");
    button.setAttribute("aria-pressed", "true");

    roundReview.hidden = false;
    reviewComparison.hidden = true;
    reviewStatus.hidden = false;
    localizeText(reviewStatus, () => chooseLanguage("Ielādē kārtas attēlus…", "Loading round images…"));
    localizeText(roundReviewHeading, () =>
        `${roundLabel(index)} · ${reviewImageLabel(round)} · ${formatPercent(round.score)}`);
    roundReviewHeading.focus();
    reviewOriginal.src = originalImageUrl(round.imageId);
    reviewHeatmap.src = roundOverlayUrl(round.imageId, round.target);
    localize(reviewHeatmap, () => { reviewHeatmap.alt = overlayLabel(round.target); });
    localizeText(reviewHeatmapCaption, () => overlayLabel(round.target));
    // Use the saved black-and-white PNG as a CSS mask for the red selection layer.
    reviewMask.style.maskImage = `url("${round.selection}")`;

    try {
        // Wait for both images so the comparison only appears after they are ready to display.
        await Promise.all([reviewOriginal.decode(), reviewHeatmap.decode()]);
        if (requestId !== reviewRequest) return;
        reviewComparison.hidden = false;
        reviewStatus.hidden = true;
    } catch {
        if (requestId !== reviewRequest) return;
        localizeText(reviewStatus, () => chooseLanguage(
            "Neizdevās ielādēt kārtas attēlus. Izvēlies kārtu vēlreiz.",
            "Could not load the round images. Select the round to try again."
        ));
    }
}

/*
 * Hide the comparison and clear the previous photo, overlay, and selection URLs.
 * Invalidate any pending image load so it cannot reopen a closed comparison.
 */
function closeRoundReview() {
    reviewRequest++;
    roundReview.hidden = true;
    reviewOriginal.removeAttribute("src");
    reviewHeatmap.removeAttribute("src");
    reviewMask.style.maskImage = "";
}
