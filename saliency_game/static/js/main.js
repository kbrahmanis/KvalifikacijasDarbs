import { createGame } from "./game/controller.js";
import { createHistory } from "./history/controller.js";
import { createUploads } from "./uploads.js";
import { showTab } from "./tabs.js";

const history = createHistory(() => {
    showTab("resultsTab");
    document.getElementById("reviewHeading").focus();
});

const uploads = createUploads(upload => {
    game.startPractice(upload);
    showTab("guessTab");
});

const game = createGame({
    onSessionCompleted: history.logSession,
    onPracticeScored: uploads.showResults
});
