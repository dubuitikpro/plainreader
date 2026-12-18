/**
 * PlainReader Automatic Cloudflare Workers + KV Sync Engine
 * Zero hardcoded repository secrets — uses a user-configured SYNC_PIN stored locally in browser storage.
 */
(function(window) {
    'use strict';

    const SYNC_ENDPOINT = 'https://plainreader-sync.dinoleeht2m.workers.dev/sync';
    const FALLBACK_SEED_FILE = 'user-data.json';
    const STORAGE_SYNC_PIN = 'plainreader-sync-pin';

    const STORAGE_WISHLIST = 'plainreader-wishlist';
    const STORAGE_FAVORITES = 'plainreader-favorites';
    const STORAGE_FINISHED = 'plainreader-finished';
    const STORAGE_THEME = 'plainreader-theme';
    const STORAGE_AUDIO_PROGRESS = 'plainreader-audio-progress';
    const STORAGE_AUDIO_BOOKMARKS = 'plainreader-audio-bookmarks';
    const STORAGE_AUDIO_NOTES = 'plainreader-audio-notes';
    const STORAGE_AUDIO_LAST_PLAYED = 'plainreader-audio-last-played';
    const STORAGE_AUDIO_STATE = 'plainreader-audio-state';
    const STORAGE_SEARCH_HISTORY = 'plainreader-search-history';
    const STORAGE_STATS = 'plainreader-stats';
    const STORAGE_BOOK_META = 'plainreader-book-meta';
    const STORAGE_AUDIO_QUEUE = 'plainreader-audio-queue';
    const STORAGE_READER_PROGRESS = 'plainreader-reader-progress';
    const STORAGE_CUSTOM_AUDIO = 'plainreader-custom-audio';
    const STORAGE_SRS_STATE = 'plainreader-srs-state';
    const STORAGE_BOOK_AUDIO_LINKS = 'plainreader-book-audio-links';
    const STORAGE_BOOK_SEARCH_SOURCE = 'plainreader-book-search-source';
    const STORAGE_LAST_UPDATED = 'plainreader-last-updated';
    const STORAGE_LAST_SYNC_TIME = 'plainreader-last-sync-time';

    let isSyncing = false;
    let pushTimer = null;
    let onSyncUpdateCallback = null;
    let lastPushTime = 0;
    const MIN_PUSH_INTERVAL = 8000;

    function parseLocal(k, def) {
        try {
            const v = localStorage.getItem(k);
            return v ? JSON.parse(v) : def;
        } catch {
            return def;
        }
    }

    function getPin() {
        try {
            return (localStorage.getItem(STORAGE_SYNC_PIN) || '').trim();
        } catch {
            return '';
        }
    }

    function setPin(pin) {
        try {
            const clean = String(pin || '').trim();
            if (clean) localStorage.setItem(STORAGE_SYNC_PIN, clean);
            else localStorage.removeItem(STORAGE_SYNC_PIN);
        } catch {}
    }

    function clearPin() {
        try {
            localStorage.removeItem(STORAGE_SYNC_PIN);
        } catch {}
    }

    function getLocalData() {
        const savedWishlist = parseLocal(STORAGE_WISHLIST, []);
        const savedFavs = parseLocal(STORAGE_FAVORITES, []);
        if (Array.isArray(savedFavs) && savedFavs.length > 0) {
            savedFavs.forEach(fb => {
                if (!fb) return;
                const exists = savedWishlist.some(wb => wb && (wb.key === fb.key || (wb.title && fb.title && wb.title.toLowerCase().trim() === fb.title.toLowerCase().trim())));
                if (!exists) savedWishlist.push(fb);
            });
            localStorage.setItem(STORAGE_WISHLIST, JSON.stringify(savedWishlist));
            localStorage.removeItem(STORAGE_FAVORITES);
        }

        return {
            version: 1,
            lastUpdated: parseInt(localStorage.getItem(STORAGE_LAST_UPDATED) || '0', 10) || Date.now(),
            wishlist: savedWishlist,
            favorites: [],
            finished: parseLocal(STORAGE_FINISHED, []),
            audioProgress: parseLocal(STORAGE_AUDIO_PROGRESS, {}),
            audioBookmarks: parseLocal(STORAGE_AUDIO_BOOKMARKS, []),
            audioNotes: parseLocal(STORAGE_AUDIO_NOTES, {}),
            lastPlayedId: parseLocal(STORAGE_AUDIO_LAST_PLAYED, null),
            audioState: parseLocal(STORAGE_AUDIO_STATE, null),
            searchHistory: parseLocal(STORAGE_SEARCH_HISTORY, []),
            stats: parseLocal(STORAGE_STATS, {}),
            bookMeta: parseLocal(STORAGE_BOOK_META, {}),
            audioQueue: parseLocal(STORAGE_AUDIO_QUEUE, []),
            readerProgress: parseLocal(STORAGE_READER_PROGRESS, {}),
            customAudio: parseLocal(STORAGE_CUSTOM_AUDIO, {}),
            srsState: parseLocal(STORAGE_SRS_STATE, {}),
            bookAudioLinks: parseLocal(STORAGE_BOOK_AUDIO_LINKS, {}),
            bookSearchSource: parseLocal(STORAGE_BOOK_SEARCH_SOURCE, null),
            theme: localStorage.getItem(STORAGE_THEME) || 'dark'
        };
    }

    function applyData(data, saveLocal = true) {
        if (!data || typeof data !== 'object') return false;

        try {
            if (saveLocal) {
                if (data.audioProgress && typeof data.audioProgress === 'object') {
                    Object.keys(data.audioProgress).forEach(k => {
                        if (data.audioProgress[k] && typeof data.audioProgress[k] === 'object' && !data.audioProgress[k].identifier) {
                            data.audioProgress[k].identifier = k;
                        }
                    });
                }
                if (data.favorites && Array.isArray(data.favorites) && data.favorites.length > 0) {
                    const curW = data.wishlist || parseLocal(STORAGE_WISHLIST, []);
                    data.favorites.forEach(fb => {
                        if (!fb) return;
                        const exists = curW.some(wb => wb && (wb.key === fb.key || (wb.title && fb.title && wb.title.toLowerCase().trim() === fb.title.toLowerCase().trim())));
                        if (!exists) curW.push(fb);
                    });
                    data.wishlist = curW;
                    data.favorites = [];
                    localStorage.removeItem(STORAGE_FAVORITES);
                }
                if (data.wishlist) localStorage.setItem(STORAGE_WISHLIST, JSON.stringify(data.wishlist));
                if (data.finished) localStorage.setItem(STORAGE_FINISHED, JSON.stringify(data.finished));
                if (data.audioProgress) localStorage.setItem(STORAGE_AUDIO_PROGRESS, JSON.stringify(data.audioProgress));
                if (data.audioBookmarks) localStorage.setItem(STORAGE_AUDIO_BOOKMARKS, JSON.stringify(data.audioBookmarks));
                if (data.audioNotes) localStorage.setItem(STORAGE_AUDIO_NOTES, JSON.stringify(data.audioNotes));
                if (data.lastPlayedId) localStorage.setItem(STORAGE_AUDIO_LAST_PLAYED, JSON.stringify(data.lastPlayedId));
                if (data.audioState) localStorage.setItem(STORAGE_AUDIO_STATE, JSON.stringify(data.audioState));
                if (data.searchHistory) localStorage.setItem(STORAGE_SEARCH_HISTORY, JSON.stringify(data.searchHistory));
                if (data.stats) localStorage.setItem(STORAGE_STATS, JSON.stringify(data.stats));
                if (data.bookMeta) localStorage.setItem(STORAGE_BOOK_META, JSON.stringify(data.bookMeta));
                if (data.audioQueue) localStorage.setItem(STORAGE_AUDIO_QUEUE, JSON.stringify(data.audioQueue));
                if (data.readerProgress) localStorage.setItem(STORAGE_READER_PROGRESS, JSON.stringify(data.readerProgress));
                if (data.customAudio) localStorage.setItem(STORAGE_CUSTOM_AUDIO, JSON.stringify(data.customAudio));
                if (data.srsState) localStorage.setItem(STORAGE_SRS_STATE, JSON.stringify(data.srsState));
                if (data.bookAudioLinks) localStorage.setItem(STORAGE_BOOK_AUDIO_LINKS, JSON.stringify(data.bookAudioLinks));
                if (data.bookSearchSource) localStorage.setItem(STORAGE_BOOK_SEARCH_SOURCE, JSON.stringify(data.bookSearchSource));
                if (data.theme) {
                    localStorage.setItem(STORAGE_THEME, data.theme);
                    document.documentElement.setAttribute('data-theme', data.theme);
                }
                if (data.lastUpdated) localStorage.setItem(STORAGE_LAST_UPDATED, data.lastUpdated.toString());
            }

            if (typeof onSyncUpdateCallback === 'function') {
                onSyncUpdateCallback(data);
            }
            window.dispatchEvent(new CustomEvent('plainreader:synced', { detail: data }));
            return true;
        } catch (e) {
            console.error('Error applying synced data:', e);
            return false;
        }
    }

    function markLocalDataUpdated() {
        localStorage.setItem(STORAGE_LAST_UPDATED, Date.now().toString());
    }

    // =========================================
    // Cloudflare Workers + KV Synchronization
    // =========================================
    async function pullFromCloud(silent = false) {
        if (isSyncing) return;

        const pin = getPin();
        if (!pin) {
            setSyncStatusVisual('needs-pin');
            // Optional read-only initial seed on brand-new browsers so home isn't empty
            if (!localStorage.getItem(STORAGE_LAST_UPDATED) && !localStorage.getItem(STORAGE_AUDIO_PROGRESS)) {
                try {
                    const rawResp = await fetch(`${FALLBACK_SEED_FILE}?v=${Date.now()}`);
                    if (rawResp.ok) {
                        const seedData = await rawResp.json();
                        applyData(seedData, true);
                    }
                } catch {}
            }
            return;
        }

        isSyncing = true;
        setSyncStatusVisual('syncing');

        try {
            const resp = await fetch(`${SYNC_ENDPOINT}?t=${Date.now()}`, {
                headers: {
                    'X-Sync-Pin': pin
                }
            });

            if (resp.status === 401) {
                isSyncing = false;
                setSyncStatusVisual('error', 'Sai mã PIN đồng bộ — vui lòng kiểm tra lại');
                if (!silent && typeof window.showToast === 'function') {
                    window.showToast('⚠️ Sai mã PIN đồng bộ! Vui lòng mở mục Đồng bộ để nhập lại.');
                }
                return;
            }

            if (!resp.ok) {
                throw new Error('Cloudflare HTTP ' + resp.status);
            }

            const remoteData = await resp.json();
            const localData = getLocalData();
            const localTs = localData.lastUpdated || 0;
            const hasExplicitLocalUpdate = Boolean(localStorage.getItem(STORAGE_LAST_UPDATED));

            if (remoteData && !remoteData.empty && typeof remoteData === 'object') {
                const remoteTs = remoteData.lastUpdated || 0;
                if (remoteTs > localTs || (!hasExplicitLocalUpdate && remoteTs > 0)) {
                    applyData(remoteData, true);
                    localStorage.setItem(STORAGE_LAST_SYNC_TIME, Date.now().toString());
                    setSyncStatusVisual('synced');
                    if (!silent && typeof window.showToast === 'function') {
                        window.showToast('✅ Đã nạp dữ liệu mới nhất từ Cloudflare!');
                    }
                } else if (localTs > remoteTs) {
                    isSyncing = false;
                    await pushToCloud(false);
                    return;
                } else {
                    localStorage.setItem(STORAGE_LAST_SYNC_TIME, Date.now().toString());
                    setSyncStatusVisual('synced');
                }
            } else if (hasExplicitLocalUpdate && localTs > 0) {
                isSyncing = false;
                await pushToCloud(false);
                return;
            } else {
                setSyncStatusVisual('synced');
            }
        } catch (err) {
            console.error('Pull from Cloudflare error:', err);
            setSyncStatusVisual('error', err.message);
            if (!silent && typeof window.showToast === 'function') {
                window.showToast('⚠️ Lỗi kết nối đồng bộ: ' + err.message);
            }
        } finally {
            isSyncing = false;
        }
    }

    async function pushToCloud(showToastFlag = false, useKeepalive = false) {
        if (isSyncing) return;

        const pin = getPin();
        if (!pin) {
            setSyncStatusVisual('needs-pin');
            if (showToastFlag && typeof window.showToast === 'function') {
                window.showToast('🔑 Hãy nhập Mã PIN trong mục Đồng bộ để bật đồng bộ đám mây');
            }
            return;
        }

        isSyncing = true;
        setSyncStatusVisual('syncing');

        const payload = getLocalData();
        payload.lastUpdated = Date.now();
        localStorage.setItem(STORAGE_LAST_UPDATED, payload.lastUpdated.toString());

        try {
            const bodyStr = JSON.stringify(payload);
            const canKeepalive = Boolean(useKeepalive && bodyStr.length < 60000);

            const putRes = await fetch(SYNC_ENDPOINT, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Sync-Pin': pin
                },
                body: bodyStr,
                ...(canKeepalive ? { keepalive: true } : {})
            });

            if (putRes.status === 401) {
                throw new Error('Sai mã PIN đồng bộ — vui lòng kiểm tra lại');
            }

            if (!putRes.ok) {
                const errJson = await putRes.json().catch(() => ({}));
                throw new Error(errJson.error || ('Cloudflare HTTP ' + putRes.status));
            }

            localStorage.setItem(STORAGE_LAST_SYNC_TIME, Date.now().toString());
            setSyncStatusVisual('synced');

            if (showToastFlag && typeof window.showToast === 'function') {
                window.showToast('✅ Đã tự động lưu dữ liệu lên Cloudflare thành công!');
            }
        } catch (err) {
            console.error('Push to Cloudflare error:', err);
            setSyncStatusVisual('error', err.message);
            if (showToastFlag && typeof window.showToast === 'function') {
                window.showToast('⚠️ ' + err.message);
            }
        } finally {
            isSyncing = false;
        }
    }

    function schedulePush(delay = 2500, immediate = false) {
        markLocalDataUpdated();
        if (pushTimer) clearTimeout(pushTimer);

        if (immediate) {
            lastPushTime = Date.now();
            pushToCloud(false);
            return;
        }

        const now = Date.now();
        const timeSince = now - lastPushTime;
        const waitTime = timeSince < MIN_PUSH_INTERVAL ? Math.max(delay, MIN_PUSH_INTERVAL - timeSince) : delay;

        pushTimer = setTimeout(() => {
            lastPushTime = Date.now();
            pushToCloud(false);
        }, waitTime);
    }

    // =========================================
    // Backup & Restore (Offline JSON)
    // =========================================
    function exportJsonFile() {
        const payload = getLocalData();
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const now = new Date().toISOString().slice(0, 10);
        a.href = url;
        a.download = `plainreader-backup-${now}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    function importJsonFile(file) {
        return new Promise((resolve, reject) => {
            if (!file) return reject(new Error('No file provided'));
            const reader = new FileReader();
            reader.onload = async (e) => {
                try {
                    const data = JSON.parse(e.target.result);
                    applyData(data, true);
                    if (getPin()) {
                        await pushToCloud(true);
                    }
                    if (typeof window.showToast === 'function') {
                        window.showToast('✅ Đã khôi phục dữ liệu từ file JSON!');
                    }
                    resolve(data);
                } catch (err) {
                    reject(err);
                }
            };
            reader.onerror = reject;
            reader.readAsText(file);
        });
    }

    // =========================================
    // UI Visual Indicators
    // =========================================
    function setSyncStatusVisual(status, errorMsg = '') {
        const dot = document.getElementById('syncStatusDot');
        const text = document.getElementById('syncStatusText');
        const meta = document.getElementById('syncLastTime');
        const indicator = document.getElementById('syncIndicator');
        const subMsg = document.getElementById('syncStatusSubMsg');

        if (dot) dot.className = 'sync-status-dot ' + status;
        if (indicator) indicator.className = 'sync-indicator ' + status;

        if (text) {
            if (status === 'synced') {
                text.textContent = 'Đang tự động đồng bộ Cloudflare KV (Hoạt động)';
            } else if (status === 'syncing') {
                text.textContent = 'Đang đồng bộ dữ liệu với Cloudflare...';
            } else if (status === 'needs-pin') {
                text.textContent = 'Chưa nhập Mã PIN Đồng Bộ';
            } else if (status === 'error') {
                text.textContent = 'Trạng thái đồng bộ: ' + (errorMsg || 'Cần kiểm tra');
            } else {
                text.textContent = 'Đang kết nối Cloudflare...';
            }
        }

        if (subMsg) {
            if (status === 'needs-pin') {
                subMsg.style.display = 'block';
                subMsg.innerHTML = '🔑 Hãy nhập <strong>Mã PIN Đồng Bộ</strong> bên dưới và bấm <strong>Lưu PIN &amp; Đồng bộ</strong> để kích hoạt trên thiết bị này.';
            } else if (status === 'error') {
                subMsg.style.display = 'block';
                subMsg.textContent = '⚠️ ' + (errorMsg || 'Không thể kết nối máy chủ đồng bộ.');
            } else {
                subMsg.style.display = 'none';
            }
        }

        if (meta) {
            const lastTs = parseInt(localStorage.getItem(STORAGE_LAST_SYNC_TIME) || '0', 10);
            if (lastTs) {
                const date = new Date(lastTs);
                meta.textContent = date.toLocaleTimeString() + ' ' + date.toLocaleDateString();
            } else {
                meta.textContent = status === 'needs-pin' ? 'Chưa kích hoạt PIN' : 'Vừa kết nối';
            }
        }
    }

    // =========================================
    // Initialization & Modal Events
    // =========================================
    async function init(onUpdate) {
        if (typeof onUpdate === 'function') {
            onSyncUpdateCallback = onUpdate;
        }

        await pullFromCloud(true);

        document.addEventListener('visibilitychange', () => {
            if (document.hidden && getPin()) {
                pushToCloud(false, true);
            }
        });
        window.addEventListener('beforeunload', () => {
            if (getPin()) {
                pushToCloud(false, true);
            }
        });

        initModalEvents();
    }

    function initModalEvents() {
        const btnOpen = document.getElementById('btnOpenSyncModal');
        const modal = document.getElementById('cloudSyncModal');
        const btnClose = document.getElementById('btnCloseSyncModal');
        const pinInput = document.getElementById('syncPinInput');
        const btnTogglePin = document.getElementById('btnToggleSyncPin');
        const btnSavePin = document.getElementById('btnSaveSyncPin');

        if (btnOpen && modal) {
            btnOpen.addEventListener('click', () => {
                if (pinInput) pinInput.value = getPin();
                setSyncStatusVisual(getPin() ? 'synced' : 'needs-pin');
                modal.style.display = 'flex';
                document.body.style.overflow = 'hidden';
            });
        }

        if (btnClose && modal) {
            btnClose.addEventListener('click', () => {
                modal.style.display = 'none';
                document.body.style.overflow = '';
            });
        }

        if (modal) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) {
                    modal.style.display = 'none';
                    document.body.style.overflow = '';
                }
            });
        }

        if (btnTogglePin && pinInput) {
            btnTogglePin.addEventListener('click', () => {
                pinInput.type = pinInput.type === 'password' ? 'text' : 'password';
            });
        }

        const handleSavePin = async () => {
            if (!pinInput) return;
            const val = pinInput.value.trim();
            if (!val) {
                clearPin();
                setSyncStatusVisual('needs-pin');
                if (typeof window.showToast === 'function') {
                    window.showToast('Đã xóa Mã PIN đồng bộ trên thiết bị này');
                }
                return;
            }
            setPin(val);
            await pullFromCloud(false);
        };

        if (btnSavePin) {
            btnSavePin.addEventListener('click', handleSavePin);
        }
        if (pinInput) {
            pinInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSavePin();
                }
            });
        }

        const btnSyncNow = document.getElementById('btnSyncNow');
        if (btnSyncNow) {
            btnSyncNow.addEventListener('click', async () => {
                btnSyncNow.disabled = true;
                await pullFromCloud(false);
                if (getPin()) {
                    await pushToCloud(true);
                }
                btnSyncNow.disabled = false;
            });
        }

        const btnExport = document.getElementById('btnExportJson');
        if (btnExport) {
            btnExport.addEventListener('click', exportJsonFile);
        }

        const inputImport = document.getElementById('inputImportJson');
        if (inputImport) {
            inputImport.addEventListener('change', async (e) => {
                const file = e.target.files && e.target.files[0];
                if (file) {
                    try {
                        await importJsonFile(file);
                    } catch (err) {
                        alert('Lỗi đọc file JSON: ' + err.message);
                    }
                }
            });
        }
    }

    window.PlainSync = {
        init,
        getLocalData,
        applyData,
        pushToCloud,
        pullFromCloud,
        pushToGitHub: pushToCloud,
        pullFromGitHub: pullFromCloud,
        schedulePush,
        triggerAutoSync: (delay = 1000, immediate = false) => schedulePush(delay, immediate),
        exportJsonFile,
        importJsonFile,
        getPin,
        setPin,
        clearPin
    };

})(window);
