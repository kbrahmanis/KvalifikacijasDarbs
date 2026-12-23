/*
 * Control quiz sessions, individual guesses, and practice rounds in the Guess tab.
 * main.js creates the game and starts practice rounds. This file uses drawing.js for the
 * canvas and shared.js for requests, image URLs, and result formatting.
 */

import {
    averageScore, calculateScore, displayPredictions, formatPercent, getCocoCatalog, getPredictions,
    loadPhoto, originalImageUrl, overlayLabel, predictionLabel, roundOverlayUrl, setPracticeImageRatio
} from "./shared.js";
import { createDrawing } from "./drawing.js";
import { chooseLanguage, localize, localizeText } from "./language.js";

// The ImageNet quiz expects precomputed rounds numbered from 1 through 50.
const IMAGENET_IMAGE_COUNT = 50;

/*
 * Connect the Guess tab's controls and keep track of the current session or practice photo.
 * Return startPractice() for main.js and report finished play through the supplied callbacks.
 */
export function createGame({ onSessionCompleted, onPracticeScored }) {
    const form = document.getElementById("sessionForm");
    const modePicker = document.getElementById("sessionMode");
    const lengthPicker = document.getElementById("sessionLength");
    const start = document.getElementById("startSessionButton");
    const startStatus = document.getElementById("sessionStartStatus");
    const progress = document.getElementById("sessionProgress");
    const completedLabel = document.getElementById("sessionCompleted");
    const meter = document.getElementById("sessionMeter");
    const average = document.getElementById("sessionAverage");
    const canvas = document.getElementById("imageCanvas");
    const board = document.getElementById("guessBoard");
    const label = document.getElementById("roundLabel");
    const instructions = document.getElementById("guessInstructions");
    const roundPredictions = document.getElementById("roundPredictions");
    const predictionList = document.getElementById("roundPredictionList");
    const picker = document.getElementById("targetPicker");
    const classes = document.getElementById("targetClass");
    const prompt = document.getElementById("targetPrompt");
    const clear = document.getElementById("clearButton");
    const submit = document.getElementById("submitButton");
    const next = document.getElementById("nextButton");
    const retry = document.getElementById("retryRoundButton");
    const overlay = document.getElementById("imageHeatmap");
    const message = document.getElementById("similarityScore");
    const results = document.getElementById("results");
    const drawing = createDrawing(canvas);

    let session = null;
    let practice = null;
    // Increment this ID when the board changes so an older asynchronous request cannot update the new round.
    let roundVersion = 0;

    /*
     * Find the COCO prediction with the chosen class ID for the current photo.
     * Store it so the prompt, score request, and overlay use the same class.
     */
    function selectTarget(classId) {
        session.target = session.catalog[session.imageIds[session.index]]
            /*
             * Compare numeric class IDs, which uniquely identify the prediction.
             * The dropdown's change handler converts its text value to a number.
             */
            .find(prediction => prediction.class_id === classId);
        return session.target;
    }

    /*
     * Read the mode and round count, then build a shuffled list of images.
     * Load the stored COCO catalog when needed and open the first round.
     */
    async function startSession(event) {
        event.preventDefault();
        const length = Number(lengthPicker.value);
        const mode = modePicker.value;
        // The allowed lengths match the three options in templates/sections/game.html.
        if (session || practice || start.disabled || ![5, 10, 20].includes(length)) return;

        localizeText(startStatus, "");
        let catalog;
        let imageIds;
        if (mode === "coco") {
            start.disabled = modePicker.disabled = lengthPicker.disabled = true;
            try {
                catalog = await getCocoCatalog();
                imageIds = Object.keys(catalog).map(Number);
                if (length > imageIds.length) {
                    localizeText(startStatus, () => chooseLanguage(
                        "Šai sesijai nepietiek COCO attēlu.", "Too few COCO images for this session."
                    ));
                    return;
                }
            } catch (error) {
                localizeText(startStatus, error.localizedMessage ?? (() => chooseLanguage(
                    "Neizdevās ielādēt COCO kārtas.", "Could not load COCO rounds."
                )));
                return;
            } finally {
                start.disabled = modePicker.disabled = lengthPicker.disabled = false;
            }
            if (practice) return;
        } else {
            /*
             * Build the ImageNet IDs from their array positions.
             * Add one because the saved filenames start at image_1.jpg.
             */
            imageIds = Array.from({ length: IMAGENET_IMAGE_COUNT }, (_, index) => index + 1);
        }

        // Shuffle from the end, swapping each position with a random position at or before it.
        // Taking a slice of this shuffled list avoids repeated images within a session.
        for (let index = imageIds.length - 1; index > 0; index--) {
            const other = Math.floor(Math.random() * (index + 1));
            [imageIds[index], imageIds[other]] = [imageIds[other], imageIds[index]];
        }
        session = { mode, catalog, imageIds: imageIds.slice(0, length), index: 0, rounds: [] };
        renderRound();
    }

    /*
     * Show how many rounds have been scored and update the progress bar.
     * Display the running average when at least one score exists.
     */
    function updateProgress() {
        const completed = session.rounds.length;
        const total = session.imageIds.length;
        localizeText(completedLabel, () => chooseLanguage(
            `Pabeigtas kārtas · ${completed} no ${total}`, `${completed} of ${total} completed`
        ));
        meter.max = total;
        meter.value = completed;
        const score = completed ? averageScore(session.rounds) : null;
        localizeText(average, () => {
            const value = score === null ? "—" : formatPercent(score);
            return chooseLanguage(`Vidējais vērtējums · ${value}`, `Running average · ${value}`);
        });
    }

    /*
     * Reset the board and show the current practice photo or quiz image.
     * Show ImageNet predictions or the COCO target picker before enabling drawing.
     */
    async function renderRound() {
        const version = ++roundVersion;
        resetBoard();
        form.hidden = Boolean(practice || session);
        progress.hidden = !session || Boolean(practice);
        if (practice) {
            const model = practice.model === "coco" ? "COCO" : "ImageNet";
            prepareRound({
                roundLabel: () => chooseLanguage(
                    `Treniņa kārta · ${model} · Tavs attēls`, `Practice round · ${model} · Your uploaded image`
                ),
                target: practice.target,
                returnLabel: () => session
                    ? chooseLanguage("Turpināt sesiju", "Resume session")
                    : chooseLanguage("Atgriezties pie sesijām", "Back to sessions")
            });
            if (practice.model !== "coco") showImageNetPredictions(practice.predictions);
            showImage(practice.photo);
            setGuessEnabled(true);
            return;
        }
        if (!session) return;

        const imageId = session.imageIds[session.index];
        const cocoPredictions = session.catalog?.[imageId];
        // Read the first prediction only when a catalog entry exists.
        // Keep any target already selected for the round, such as when resuming after practice.
        session.target ??= cocoPredictions?.[0];
        updateProgress();
        const number = session.index + 1;
        const total = session.imageIds.length;
        prepareRound({
            roundLabel: () => chooseLanguage(`${number}. kārta no ${total}`, `Round ${number} of ${total}`),
            predictions: cocoPredictions,
            target: session.target
        });
        localizeText(message, () => chooseLanguage("Ielādē kārtu…", "Loading round…"));
        try {
            const [photo, predictions] = await Promise.all([
                loadPhoto(originalImageUrl(imageId)),
                cocoPredictions ?? session.predictions ?? getPredictions(imageId)
            ]);
            // Ignore late responses if the player started a practice round while loading.
            if (version !== roundVersion) return;
            if (session.mode === "classic") showImageNetPredictions(predictions);
            showImage(photo, session.pausedMask);
            session.predictions = predictions;
            session.pausedMask = null;
            localizeText(message, "");
            const result = session.rounds[session.index];
            setGuessEnabled(!result);
            if (result) showSessionResult(result);
        } catch {
            if (version !== roundVersion) return;
            localizeText(message, () => chooseLanguage(
                "Neizdevās ielādēt šīs kārtas attēlu vai prognozes.", "Could not load this round's image or predictions."
            ));
            retry.hidden = false;
        }
    }

    /*
     * Display the scored round using its saved target to build the overlay URL.
     * Let the player finish the session on the last round or advance to the next round.
     */
    function showSessionResult(result) {
        const last = session.rounds.length === session.imageIds.length;
        const nextLabel = () => last ? chooseLanguage("Pabeigt sesiju", "Finish session") : chooseLanguage("Tālāk", "Next");
        showResult(result, roundOverlayUrl(result.imageId, result.target), nextLabel);
    }

    /*
     * Score the current drawing and display its overlay and predictions.
     * Send a quiz mask to Flask. For practice, compare it with the mask supplied by the upload endpoint.
     */
    async function submitGuess() {
        const version = roundVersion;
        next.disabled = true;
        setGuessEnabled(false);
        hideResult();
        try {
            if (practice) {
                const score = drawing.scoreUploadedSelection(practice.saliencyMask);
                showResult({ score, predictions: practice.predictions, target: practice.target }, practice.overlay);
                onPracticeScored(practice);
                return;
            }
            const imageId = session.imageIds[session.index];
            const target = session.target;
            const selection = drawing.exportMask();
            const score = await calculateScore(selection, imageId, target);
            if (version !== roundVersion) return;
            const predictions = session.predictions;
            const result = { imageId, score, selection, predictions, target };
            session.rounds.push(result);
            updateProgress();
            showSessionResult(result);
        } catch (error) {
            if (version !== roundVersion) return;
            console.error("Submission failed:", error);
            localizeText(message, () => chooseLanguage(
                "Neizdevās aprēķināt līdzības vērtējumu.", "Could not calculate the similarity score."
            ));
        } finally {
            if (version === roundVersion) {
                next.disabled = false;
                // Practice allows another attempt. A scored session round stays locked to one result.
                setGuessEnabled(Boolean(practice) || !session.rounds[session.index]);
            }
        }
    }

    /*
     * Advance a scored quiz round, finish the session, or exit an uploaded practice round.
     * Clear the previous target before moving to the next numbered quiz image.
     */
    function nextRound() {
        if (practice) {
            practice = null;
        } else if (!session?.rounds[session.index]) {
            return;
        } else if (session.rounds.length === session.imageIds.length) {
            const completed = {
                id: crypto.randomUUID(),
                finishedAt: Date.now(),
                mode: session.mode,
                /*
                 * Copy only the fields needed for session history.
                 * Store the chosen prediction and PNG selection so the Results tab can reopen them.
                 */
                rounds: session.rounds.map(({ imageId, score, selection, target }) => ({
                    imageId, score, selection, target
                }))
            };
            session = null;
            renderRound();
            onSessionCompleted(completed);
            return;
        } else {
            session.index++;
            session.target = null;
            session.predictions = null;
        }
        renderRound();
    }

    /*
     * Open an uploaded image as a practice round.
     * If a quiz is in progress, save its current drawing so it can be restored afterward.
     */
    function startPractice(upload) {
        if (session && !practice && !canvas.hidden) {
            session.pausedMask = drawing.snapshot();
        }
        practice = upload;
        renderRound();
    }

    // Update the round controls and draw the selected image.
    /*
     * Hide the overlay and prediction list and clear the displayed score.
     * Remove the old image URL so it cannot carry over to another round.
     */
    function hideResult() {
        overlay.hidden = true;
        overlay.removeAttribute("src");
        localizeText(message, "");
        results.hidden = true;
        localizeText(document.getElementById("predictions"), "");
    }

    /*
     * Hide the round controls and disable drawing while preparing the next view.
     * Clear the labels and previous results before loading the new photo.
     */
    function resetBoard() {
        setGuessEnabled(false);
        canvas.hidden = true;
        board.hidden = true;
        localizeText(label, "");
        localizeText(instructions, "");
        instructions.hidden = true;
        roundPredictions.hidden = true;
        localizeText(predictionList, "");
        picker.hidden = true;
        next.hidden = true;
        next.disabled = false;
        retry.hidden = true;
        hideResult();
    }

    /*
     * Name the prediction the player is trying to explain.
     */
    function guessPrompt(target, top = false) {
        const label = predictionLabel(target);
        const prediction = top ? chooseLanguage("pirmo prognozi", "the top prediction") : chooseLanguage("prognozi", "the prediction");
        return chooseLanguage(
            `Iekrāso apgabalus, kuri, tavuprāt, visvairāk ietekmēja ${prediction} „${label}”.`,
            `Mark the area you think contributed most to ${prediction} “${label}”.`
        );
    }

    /*
     * Show the ranked predictions as a clue for an ImageNet guess.
     * The top label is a prompt. ImageNet still uses its existing quiz map and score.
     */
    function showImageNetPredictions(predictions) {
        if (!predictions.length) return;
        displayPredictions(predictions, predictionList);
        localizeText(instructions, () => guessPrompt(predictions[0], true));
        roundPredictions.hidden = false;
    }

    /*
     * Set up the labels and controls for a quiz or practice round.
     * Build the class dropdown when the round has selectable COCO predictions.
     */
    function prepareRound({ roundLabel, predictions, target, returnLabel }) {
        board.classList.toggle("practice-image-group", Boolean(returnLabel));
        board.hidden = false;
        localizeText(label, roundLabel);
        picker.hidden = !predictions;
        instructions.hidden = Boolean(predictions);
        localizeText(instructions, () => returnLabel && target
            ? guessPrompt(target)
            : chooseLanguage(
                "Iekrāso apgabalus, kuri, tavuprāt, visvairāk ietekmēja modeļa prognozi.",
                "Paint over the areas you believe were most important to the model's prediction."
            ));
        if (predictions) {
            classes.replaceChildren();
            /*
             * Add one option per prediction and keep its class ID as the value.
             * Label the first option as the top prediction for this photo.
             */
            predictions.forEach((prediction, index) => {
                const option = document.createElement("option");
                option.value = String(prediction.class_id);
                localizeText(option, () => {
                    const label = predictionLabel(prediction);
                    return index === 0 ? `${label} (${chooseLanguage("pirmā prognoze", "top prediction")})` : label;
                });
                classes.appendChild(option);
            });
            classes.value = String(target.class_id);
            localizeText(prompt, () => guessPrompt(target));
        }
        if (returnLabel) showNext(returnLabel);
    }

    /*
     * Show the button used to leave the current round.
     * Set its label to the action available in the current game state.
     */
    function showNext(text) {
        localizeText(next, text);
        next.hidden = false;
    }

    /*
     * Draw the loaded photo and restore a selection if one was saved.
     * Use the shared practice sizing rules for uploaded photos.
     */
    function showImage(photo, selection) {
        const practice = board.classList.contains("practice-image-group");
        if (practice) setPracticeImageRatio(board, photo);
        // Give a tiny upload at least a 480-pixel long side in the canvas pixel grid.
        // A quiz photo uses its natural pixel size. CSS controls how large the canvas appears on screen.
        drawing.setImage(photo, selection, practice ? 480 : 0);
        canvas.hidden = false;
    }

    /*
     * Enable or disable the drawing tool and the Guess tab buttons together.
     * Keep the class picker disabled when the current round does not show it.
     */
    function setGuessEnabled(enabled) {
        drawing.setEnabled(enabled);
        clear.disabled = !enabled;
        submit.disabled = !enabled;
        classes.disabled = !enabled || picker.hidden;
    }

    /*
     * Show the score, model overlay, and prediction list for a submitted guess.
     * Update the next button label when this result belongs to a quiz session.
     */
    function showResult({ score, predictions, target }, overlayUrl, nextLabel) {
        localizeText(message, () => {
            const caption = chooseLanguage("Līdzība siltumkartei", "Similarity to heatmap");
            const category = target ? ` · ${predictionLabel(target)}` : "";
            return `${caption}${category} · ${formatPercent(score)}`;
        });
        overlay.src = overlayUrl;
        localize(overlay, () => { overlay.alt = overlayLabel(target); });
        overlay.hidden = false;
        if (roundPredictions.hidden) {
            displayPredictions(predictions, document.getElementById("predictions"));
            results.hidden = false;
        }
        if (nextLabel) showNext(nextLabel);
    }

    /*
     * Erase the selection when the player clicks Clear.
     * Hide any result currently displayed for that selection.
     */
    clear.addEventListener("click", () => {
        drawing.clear();
        hideResult();
    });
    /*
     * Score the current selection when the player clicks Submit guess.
     * Check the button state before starting the async scoring work.
     */
    submit.addEventListener("click", () => {
        if (!submit.disabled) submitGuess();
    });
    /*
     * Handle the button that advances, finishes, or exits a round.
     * Ignore it while a quiz score is still being calculated.
     */
    next.addEventListener("click", () => {
        if (!next.disabled) nextRound();
    });
    /*
     * Change the target to the newly selected COCO class.
     * Clear the drawing first because it was made for a different prediction.
     */
    classes.addEventListener("change", () => {
        if (classes.disabled) return;
        drawing.clear();
        hideResult();
        const target = selectTarget(Number(classes.value));
        localizeText(prompt, () => guessPrompt(target));
    });

    retry.addEventListener("click", renderRound);
    form.addEventListener("submit", startSession);
    /*
     * Clear the previous session-start message when the player changes mode.
     * Leave the new mode selected for the next Start session action.
     */
    modePicker.addEventListener("change", () => localizeText(startStatus, ""));
    renderRound();
    return { startPractice };
}
