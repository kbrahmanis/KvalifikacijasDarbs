/*
 * Start the browser side of the game and connect its tabs and feature modules.
 * templates/index.html loads this file. It wires game.js, history.js, and uploads.js together.
 */

import { createGame } from "./game.js";
import { createHistory } from "./history.js";
import { createUploads } from "./uploads.js";

/*
 * Run this callback when history.js logs a finished session.
 * Open the Results tab and move keyboard focus to its summary.
 */
const history = createHistory(() => {
    showTab("resultsTab");
    document.getElementById("reviewHeading").focus();
});

/*
 * Run this callback when uploads.js has decoded the analyzed photo.
 * Start a practice round with the returned data and switch to the Guess tab.
 */
const uploads = createUploads(upload => {
    game.startPractice(upload);
    showTab("guessTab");
});

// Connect the game to the two actions it reports back to this file.
// Completed sessions go to history.js. Scored practice rounds go to uploads.js.
const game = createGame({
    onSessionCompleted: history.logSession,
    onPracticeScored: uploads.showResults
});

const guessTab = document.getElementById("guessTab");
const uploadTab = document.getElementById("uploadTab");
const resultsTab = document.getElementById("resultsTab");
const tabs = [guessTab, uploadTab, resultsTab];

/*
 * Show the requested tab's panel and hide the other panels.
 * Synchronize the selected state, keyboard tab order, and focus.
 */
function showTab(id) {
    const tab = document.getElementById(id);
    for (const item of tabs) {
        const active = item === tab;
        const panel = document.getElementById(item.getAttribute("aria-controls"));
        panel.hidden = !active;
        item.setAttribute("aria-selected", String(active));
        // Only the selected tab stays in the normal Tab-key order. The arrow keys move between tabs.
        item.tabIndex = active ? 0 : -1;
    }
    tab.focus();
}

for (const [index, tab] of tabs.entries()) {
    /*
     * Switch panels when the player clicks this tab.
     * Pass the clicked tab's ID to the shared tab function.
     */
    tab.addEventListener("click", () => showTab(tab.id));
    /*
     * Move between tabs with the left and right arrow keys.
     * Cycle around at either end of the tab list.
     */
    tab.addEventListener("keydown", (event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            const direction = event.key === "ArrowRight" ? 1 : -1;
            // Adding the tab count prevents a negative index. The remainder wraps to the first tab or the last.
            showTab(tabs[(index + direction + tabs.length) % tabs.length].id);
        }
    });
}
