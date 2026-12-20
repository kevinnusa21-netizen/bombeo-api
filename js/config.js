const STORAGE_KEY = 'bombeo_pruebas_guardadas_v2';
const ACTIVE_SESSION_KEY = 'bombeo_sesion_activa_v1';
const API_BASE_KEY = 'bombeo_24h_api_base_v1';
const SYNC_QUEUE_KEY = 'bombeo_24h_sync_queue_v1';
const DEVICE_KEY_STORAGE = 'bombeo_24h_device_key_v1';
const MAX_SECONDS = 86400;

const SEQUENCE = [
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9,
    10, 12, 14, 16, 18, 20, 25, 30,
    35, 40, 45, 50, 55, 60, 70, 80,
    90, 100, 110, 120, 140, 160, 180,
    200, 220, 240, 270, 300, 330, 360,
    420, 480, 540, 600, 720, 840, 960,
    1080, 1200, 1320, 1440
];
const MILESTONES = [10, 20, 60, 120, 240, 360, 600];

const state = {
    timer: null,
    autosaveTimer: null,
    messageTimeout: null,
    resetConfirmTimeout: null,
    resetArmed: false,
    seconds: 0,
    accelerated: false,
    startTime: null,
    startTimestamp: null,
    isRunningFlag: false,
    autoSavedOnFinish: false,
    activeAlertMilestone: null,
    alertedMilestones: new Set(),
    milestoneReadings: {},
    wakeLockSentinel: null
};