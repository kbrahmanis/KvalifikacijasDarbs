/*
 * Save completed sessions in the browser and display the Results tab.
 * main.js calls createHistory() and connects logSession() to game.js. This file uses
 * shared.js to find original photos and the heatmap for each round's saved target.
 */

import {
    averageScore, formatPercent, originalImageUrl, overlayLabel, predictionLabel, roundOverlayUrl
} from "./shared.js";
import { chooseLanguage, languageLocale, localize, localizeText } from "./language.js";

/*
 * Start loading browser history and connect the saved-session picker.
 * Return logSession() so main.js can connect the end of a quiz to the Results tab.
 */
export function createHistory(onSessionLogged) {
    const status = document.getElementById("historyStatus");
    const picker = document.getElementById("historyPicker");
    const select = document.getElementById("historySelect");
    const sessions = [];
    let selectedSession = null;
    let storageError = false;
    const database = openHistoryDatabase();
    const ready = loadHistory();

    /*
     * Read sessions from IndexedDB and put the most recent ones first.
     * Update the picker and show the latest stored session when one is available.
     */
    async function loadHistory() {
        try {
            const saved = await readSessions(await database);
            sessions.push(...saved.reverse());
        } catch (error) {
            storageError = true;
            console.error("Could not load session history:", error);
        }
        updatePicker();
        if (!selectedSession && sessions.length) selectSession(0);
    }

    /*
     * Refresh the session chooser with each session's date, mode, size, and average.
     * Show the empty state or a browser storage message when appropriate.
     */
    function updatePicker() {
        picker.hidden = sessions.length === 0;
        status.hidden = sessions.length > 0 && !storageError;
        localizeText(status, () => storageError
            ? chooseLanguage(
                "Pārlūka krātuve nav pieejama. Dažas sesijas var būt pieejamas tikai līdz lapas aizvēršanai.",
                "Browser storage is unavailable. Some sessions may only be available on this page."
            )
            : chooseLanguage("Vēl nav saglabāta neviena sesija.", "No sessions have been logged yet."));
        select.replaceChildren();
        /*
         * Create one option from the fields stored for each finished session.
         * Use that session's current position in the local list as the option value.
         */
        sessions.forEach(({ finishedAt, mode, rounds }, index) => {
            const option = document.createElement("option");
            const model = mode === "coco" ? "COCO" : "ImageNet";
            option.value = String(index);
            localizeText(option, () => {
                const date = new Date(finishedAt).toLocaleString(languageLocale());
                const count = chooseLanguage(`${rounds.length} attēli`, `${rounds.length} images`);
                return `${date} · ${model} · ${count} · ${formatPercent(averageScore(rounds))}`;
            });
            select.appendChild(option);
        });
        if (selectedSession) select.value = String(sessions.indexOf(selectedSession));
    }

    /*
     * Set the current session from its position in the local list.
     * Update the picker and show that session's scores.
     */
    function selectSession(index) {
        selectedSession = sessions[index];
        select.value = String(index);
        showSessionReview(selectedSession.rounds);
    }

    /*
     * Add a new session to the Results tab and show it immediately.
     * Wait for the history load to finish before writing the new entry to IndexedDB.
     */
    async function logSession(session) {
        sessions.unshift(session);
        updatePicker();
        selectSession(0);
        onSessionLogged();

        await ready;
        try {
            await saveSession(await database, session);
        } catch (error) {
            storageError = true;
            console.error("Could not save session history:", error);
            updatePicker();
        }
    }

    /*
     * Open the completed session selected in the dropdown.
     * Convert the option's string value into its numeric position in the local list.
     */
    select.addEventListener("change", () => selectSession(Number(select.value)));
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

// Save completed sessions in the browser so they survive a reload.
/*
 * Open the browser-local saliency-game database.
 * Create an automatically numbered sessions store when IndexedDB first initializes it.
 */
function openHistoryDatabase() {
    /*
     * Wrap the browser's database events in a Promise.
     * The rest of the history code can then wait for the connection with await.
     */
    return new Promise((resolve, reject) => {
        const request = indexedDB.open("saliency-game", 1);
        /*
         * Create the sessions store when the version-one database is set up.
         * Let IndexedDB assign a new key for each completed session.
         */
        request.onupgradeneeded = () => {
            request.result.createObjectStore("sessions", { autoIncrement: true });
        };
        /*
         * Resolve the Promise when opening the database succeeds.
         * Return the connection so later operations can use it.
         */
        request.onsuccess = () => resolve(request.result);
        /*
         * Reject the Promise if the browser cannot open the database.
         * The history code can show the storage error to the player.
         */
        request.onerror = () => reject(request.error);
    });
}

/*
 * Get every completed session from the browser's sessions store.
 * Return the entries once the read request succeeds.
 */
function readSessions(database) {
    /*
     * Wrap the IndexedDB read request in a Promise.
     * Use a read-only transaction because the saved entries are only being displayed.
     */
    return new Promise((resolve, reject) => {
        const request = database.transaction("sessions").objectStore("sessions").getAll();
        /*
         * Resolve with the completed session records when the read succeeds.
         * Use the list to populate the history picker.
         */
        request.onsuccess = () => resolve(request.result);
        /*
         * Reject with the database error if the read fails.
         * Let loadHistory() handle the failed request.
         */
        request.onerror = () => reject(request.error);
    });
}

/*
 * Append one completed session to IndexedDB.
 * Wait for the write transaction to finish before treating the session as saved.
 */
function saveSession(database, session) {
    /*
     * Wrap the write transaction in a Promise.
     * Wait for the whole transaction to commit so the result reports a completed write.
     */
    return new Promise((resolve, reject) => {
        const transaction = database.transaction("sessions", "readwrite");
        transaction.oncomplete = resolve;
        /*
         * Reject the save if IndexedDB rolls back the transaction.
         * Let logSession() update the storage message.
         */
        transaction.onabort = () => reject(transaction.error);
        transaction.objectStore("sessions").add(session);
    });
}
