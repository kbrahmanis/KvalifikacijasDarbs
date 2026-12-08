import { averageScore } from "../presentation.js";
import { showSessionReview } from "./review.js";
import { openHistoryDatabase, readSessions, saveSession } from "./storage.js";

export function createHistory(onSessionLogged) {
    const status = document.getElementById("historyStatus");
    const picker = document.getElementById("historyPicker");
    const select = document.getElementById("historySelect");
    const sessions = [];
    let selectedSession = null;
    let storageError = false;
    const database = openHistoryDatabase();
    const ready = loadHistory();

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

    function updatePicker() {
        picker.hidden = sessions.length === 0;
        status.hidden = sessions.length > 0 && !storageError;
        status.textContent = sessions.length
            ? "Browser storage is unavailable. Some sessions may only be available on this page."
            : "No sessions have been logged yet.";
        select.replaceChildren();
        sessions.forEach(({ finishedAt, mode, rounds }, index) => {
            const option = document.createElement("option");
            const date = new Date(finishedAt).toLocaleString();
            const model = mode === "coco" ? "COCO" : "ImageNet";
            option.value = String(index);
            option.textContent = `${date} · ${model} · ${rounds.length} images · ${averageScore(rounds)}%`;
            select.appendChild(option);
        });
        if (selectedSession) select.value = String(sessions.indexOf(selectedSession));
    }

    function selectSession(index) {
        selectedSession = sessions[index];
        select.value = String(index);
        showSessionReview(selectedSession.rounds);
    }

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

    select.addEventListener("change", () => selectSession(Number(select.value)));
    return { logSession };
}
