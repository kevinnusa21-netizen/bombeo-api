function getDeviceKey() {
    let key = localStorage.getItem(DEVICE_KEY_STORAGE);
    if (!key) {
        key = 'dev_' + (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2));
        localStorage.setItem(DEVICE_KEY_STORAGE, key);
    }
    return key;
}

function getApiBase() {
    const saved = (localStorage.getItem(API_BASE_KEY) || '').trim().replace(/\/+$/, '');
    if (!saved || /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(saved)) {
        return 'https://bombeo-api.onrender.com';
    }
    return saved;
}

function syncApiGlobals() {
    const base = getApiBase();
    window.API_BASE_URL = base;
    window.BOMBO_API_URL = base;
    return base;
}

function setApiBase(url) {
    const clean = (url || '').trim().replace(/\/+$/, '');
    if (clean) localStorage.setItem(API_BASE_KEY, clean);
    else localStorage.removeItem(API_BASE_KEY);
    syncApiGlobals();
    flushSyncQueue();
}

function loadSyncQueue() {
    try { return JSON.parse(localStorage.getItem(SYNC_QUEUE_KEY) || '[]'); }
    catch { return []; }
}

function saveSyncQueue(q) {
    localStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(q));
}

async function flushSyncQueue() {
    const queue = loadSyncQueue();
    if (!queue.length) return;
    const base = syncApiGlobals();
    const remaining = [];
    for (const item of queue) {
        try {
            const res = await fetch(`${base}${item.endpoint}`, {
                method: item.method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(item.payload)
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
        } catch {
            remaining.push(item);
            break;
        }
    }
    saveSyncQueue(remaining);
}

function queueNeonRequest(method, endpoint, payload) {
    const queue = loadSyncQueue();
    queue.push({ method, endpoint, payload });
    saveSyncQueue(queue);
    flushSyncQueue();
}

function getSavedTests() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); }
    catch { return []; }
}

function setSavedTests(list) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    updateSavedCountLabel();
}

async function fetchCloudTests(limit = 50) {
    const base = syncApiGlobals();
    const res = await fetch(`${base}/tests?limit=${limit}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return Array.isArray(data.tests) ? data.tests : [];
}

async function syncSavedTestsFromCloud() {
    try {
        const cloudTests = await fetchCloudTests(50);
        const normalized = cloudTests.map(t => ({
            id: `neon_${t.id}`,
            cloudId: t.id,
            wellName: t.well_name || '',
            location: t.location || '',
            startedAt: t.started_at,
            elapsedSeconds: Number(t.elapsed_seconds || 0),
            autoFinished: Boolean(t.auto_finished),
            createdAt: t.created_at,
            source: 'cloud'
        }));
        setSavedTests(normalized);
        return normalized;
    } catch {
        return getSavedTests();
    }
}

syncApiGlobals();
window.addEventListener('online', flushSyncQueue);