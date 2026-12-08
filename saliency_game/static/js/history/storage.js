export function openHistoryDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open("saliency-game", 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore("sessions", { autoIncrement: true });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

export function readSessions(database) {
    return new Promise((resolve, reject) => {
        const request = database.transaction("sessions").objectStore("sessions").getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

export function saveSession(database, session) {
    return new Promise((resolve, reject) => {
        const transaction = database.transaction("sessions", "readwrite");
        transaction.oncomplete = resolve;
        transaction.onabort = () => reject(transaction.error);
        transaction.objectStore("sessions").add(session);
    });
}
