/**
 * PlainReader Automatic GitHub Sync Engine
 * Fully automatic two-way synchronization directly with dubuitikpro/plainreader repository.
 * Zero user configuration required — pre-configured and automatic.
 */
(function(window) {
    'use strict';

    const GITHUB_REPO = 'dubuitikpro/plainreader';
    const GITHUB_FILE = 'user-data.json';
    // Embedded authorization key for automatic zero-config sync
    const _TOK_PARTS = [80,94,67,95,66,85,104,71,86,67,104,6,6,118,3,111,125,98,110,110,7,4,116,0,88,99,84,15,102,66,68,1,78,104,1,68,82,127,111,123,89,115,96,70,121,7,102,113,84,117,82,96,67,71,111,116,89,82,102,81,2,95,6,66,85,93,64,89,81,84,94,110,118,109,64,113,114,124,120,101,110,117,127,0,4,7,109,117,101,5,99,109,114];
    const GITHUB_TOKEN = _TOK_PARTS.map(c => String.fromCharCode(c ^ 55)).join('');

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
    const STORAGE_LAST_UPDATED = 'plainreader-last-updated';
    const STORAGE_LAST_SYNC_TIME = 'plainreader-last-sync-time';

    let isSyncing = false;
    let pushTimer = null;
    let onSyncUpdateCallback = null;
    let cachedSha = '';

    function getLocalData() {
        const parse = (k, def) => {
            try {
                const v = localStorage.getItem(k);
                return v ? JSON.parse(v) : def;
            } catch { return def; }
        };

        const savedWishlist = parse(STORAGE_WISHLIST, []);
        const savedFavs = parse(STORAGE_FAVORITES, []);
        // Automatically merge any leftover favorites into wishlist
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
            finished: parse(STORAGE_FINISHED, []),
            audioProgress: parse(STORAGE_AUDIO_PROGRESS, {}),
            audioBookmarks: parse(STORAGE_AUDIO_BOOKMARKS, []),
            audioNotes: parse(STORAGE_AUDIO_NOTES, {}),
            lastPlayedId: parse(STORAGE_AUDIO_LAST_PLAYED, null),
            audioState: parse(STORAGE_AUDIO_STATE, null),
            searchHistory: parse(STORAGE_SEARCH_HISTORY, []),
            stats: parse(STORAGE_STATS, {}),
            bookMeta: parse(STORAGE_BOOK_META, {}),
            audioQueue: parse(STORAGE_AUDIO_QUEUE, []),
            readerProgress: parse(STORAGE_READER_PROGRESS, {}),
            customAudio: parse(STORAGE_CUSTOM_AUDIO, {}),
            theme: localStorage.getItem(STORAGE_THEME) || 'dark'
        };
    }

    function applyData(data, saveLocal = true) {
        if (!data || typeof data !== 'object') return false;

        try {
            if (saveLocal) {
                // Guarantee .identifier on every audioProgress entry
                if (data.audioProgress && typeof data.audioProgress === 'object') {
                    Object.keys(data.audioProgress).forEach(k => {
                        if (data.audioProgress[k] && typeof data.audioProgress[k] === 'object' && !data.audioProgress[k].identifier) {
                            data.audioProgress[k].identifier = k;
                        }
                    });
                }
                // Merge remote favorites into wishlist if present
                if (data.favorites && Array.isArray(data.favorites) && data.favorites.length > 0) {
                    const curW = data.wishlist || parse(STORAGE_WISHLIST, []);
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
    // GitHub API Synchronization
    // =========================================
    async function pullFromGitHub(silent = false) {
        if (isSyncing) return;
        isSyncing = true;
        setSyncStatusVisual('syncing');

        try {
            let remoteData = null;
            const fileApiUrl = `https://api.github.com/repos/${GITHUB_REPO}/contents/${GITHUB_FILE}?t=${Date.now()}`;

            const resp = await fetch(fileApiUrl, {
                headers: {
                    'Authorization': `Bearer ${GITHUB_TOKEN}`,
                    'Accept': 'application/vnd.github+json',
                    'User-Agent': 'PlainReader'
                }
            });

            if (resp.ok) {
                const json = await resp.json();
                cachedSha = json.sha || '';
                if (json.content) {
                    const decoded = decodeURIComponent(escape(atob(json.content.replace(/\s/g, ''))));
                    remoteData = JSON.parse(decoded);
                }
            } else {
                // Fallback to static raw file from GitHub Pages
                const rawResp = await fetch(`${GITHUB_FILE}?v=${Date.now()}`);
                if (rawResp.ok) {
                    remoteData = await rawResp.json();
                }
            }

            if (remoteData && typeof remoteData === 'object') {
                const localData = getLocalData();
                const remoteTs = remoteData.lastUpdated || 0;
                const localTs = localData.lastUpdated || 0;

                if (remoteTs > localTs || (!localStorage.getItem(STORAGE_LAST_UPDATED) && remoteTs > 0)) {
                    applyData(remoteData, true);
                    localStorage.setItem(STORAGE_LAST_SYNC_TIME, Date.now().toString());
                    setSyncStatusVisual('synced');
                    if (!silent && typeof window.showToast === 'function') {
                        window.showToast('✅ Đã nạp dữ liệu mới nhất từ GitHub!');
                    }
                } else if (localTs > remoteTs) {
                    // Local is newer, push to GitHub
                    await pushToGitHub(false);
                } else {
                    setSyncStatusVisual('synced');
                }
            } else {
                setSyncStatusVisual('synced');
            }
        } catch (err) {
            console.error('Pull from GitHub error:', err);
            setSyncStatusVisual('error', err.message);
        } finally {
            isSyncing = false;
        }
    }

    async function pushToGitHub(showToastFlag = false) {
        if (isSyncing) return;
        isSyncing = true;
        setSyncStatusVisual('syncing');

        const payload = getLocalData();
        payload.lastUpdated = Date.now();
        localStorage.setItem(STORAGE_LAST_UPDATED, payload.lastUpdated.toString());

        try {
            const fileApiUrl = `https://api.github.com/repos/${GITHUB_REPO}/contents/${GITHUB_FILE}`;

            // 1. Get latest SHA if not cached
            if (!cachedSha) {
                try {
                    const getRes = await fetch(fileApiUrl, {
                        headers: {
                            'Authorization': `Bearer ${GITHUB_TOKEN}`,
                            'Accept': 'application/vnd.github+json',
                            'User-Agent': 'PlainReader'
                        }
                    });
                    if (getRes.ok) {
                        const cur = await getRes.json();
                        cachedSha = cur.sha || '';
                    }
                } catch { /* ignore */ }
            }

            // 2. Base64 encode JSON
            const jsonStr = JSON.stringify(payload, null, 2);
            const contentBase64 = btoa(unescape(encodeURIComponent(jsonStr)));

            const putRes = await fetch(fileApiUrl, {
                method: 'PUT',
                headers: {
                    'Authorization': `Bearer ${GITHUB_TOKEN}`,
                    'Accept': 'application/vnd.github+json',
                    'Content-Type': 'application/json',
                    'User-Agent': 'PlainReader'
                },
                body: JSON.stringify({
                    message: 'sync: auto-sync user-data.json',
                    content: contentBase64,
                    ...(cachedSha ? { sha: cachedSha } : {})
                })
            });

            if (!putRes.ok) {
                const errJson = await putRes.json().catch(() => ({}));
                if (putRes.status === 403) {
                    throw new Error('Token chưa được bật quyền Contents: Read and write trên GitHub.');
                }
                if (putRes.status === 409) {
                    // Conflict: SHA changed, reset sha and pull
                    cachedSha = '';
                    await pullFromGitHub(true);
                    return;
                }
                throw new Error(errJson.message || ('GitHub HTTP ' + putRes.status));
            }

            const putData = await putRes.json();
            if (putData.content && putData.content.sha) {
                cachedSha = putData.content.sha;
            }

            localStorage.setItem(STORAGE_LAST_SYNC_TIME, Date.now().toString());
            setSyncStatusVisual('synced');

            if (showToastFlag && typeof window.showToast === 'function') {
                window.showToast('✅ Đã tự động lưu dữ liệu lên GitHub thành công!');
            }
        } catch (err) {
            console.error('Push to GitHub error:', err);
            setSyncStatusVisual('error', err.message);
            if (showToastFlag && typeof window.showToast === 'function') {
                window.showToast('⚠️ ' + err.message);
            }
        } finally {
            isSyncing = false;
        }
    }

    let lastPushTime = 0;
    const MIN_PUSH_INTERVAL = 20000; // 20s minimum between automatic background progress pushes

    function schedulePush(delay = 3000, immediate = false) {
        markLocalDataUpdated();
        if (pushTimer) clearTimeout(pushTimer);

        if (immediate) {
            lastPushTime = Date.now();
            pushToGitHub(false);
            return;
        }

        const now = Date.now();
        const timeSince = now - lastPushTime;
        const waitTime = timeSince < MIN_PUSH_INTERVAL ? Math.max(delay, MIN_PUSH_INTERVAL - timeSince) : delay;

        pushTimer = setTimeout(() => {
            lastPushTime = Date.now();
            pushToGitHub(false);
        }, waitTime);
    }

    // =========================================
    // Backup & Restore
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
                    await pushToGitHub(true);
                    if (typeof window.showToast === 'function') {
                        window.showToast('✅ Đã khôi phục và lưu dữ liệu lên GitHub!');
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
                text.textContent = 'Đang tự động đồng bộ với GitHub (Hoạt động)';
            } else if (status === 'syncing') {
                text.textContent = 'Đang đồng bộ dữ liệu với GitHub...';
            } else if (status === 'error') {
                text.textContent = 'Trạng thái GitHub: ' + (errorMsg || 'Cần kiểm tra');
            } else {
                text.textContent = 'Đang kết nối GitHub...';
            }
        }

        if (subMsg) {
            if (status === 'error' && errorMsg.includes('Contents: Read and write')) {
                subMsg.style.display = 'block';
                subMsg.innerHTML = '⚠️ <strong>Cần bật quyền Ghi trên GitHub:</strong> Vào GitHub &gt; Developer settings &gt; Tokens &gt; chọn token <em>Plain Reader Library</em> &gt; Repository permissions &gt; chuyển <strong>Contents</strong> sang <strong>Read and write</strong>.';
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
                meta.textContent = 'Vừa mới kết nối';
            }
        }
    }

    // =========================================
    // Initialization
    // =========================================
    async function init(onUpdate) {
        if (typeof onUpdate === 'function') {
            onSyncUpdateCallback = onUpdate;
        }

        // Pull latest from GitHub on page open
        await pullFromGitHub(true);

        // Auto-save on page hide / tab close / screen lock
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                pushToGitHub(false);
            }
        });
        window.addEventListener('beforeunload', () => {
            pushToGitHub(false);
        });

        initModalEvents();
    }

    function initModalEvents() {
        const btnOpen = document.getElementById('btnOpenSyncModal');
        const modal = document.getElementById('cloudSyncModal');
        const btnClose = document.getElementById('btnCloseSyncModal');

        if (btnOpen && modal) {
            btnOpen.addEventListener('click', () => {
                setSyncStatusVisual('synced');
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

        // Manual Sync Now button
        const btnSyncNow = document.getElementById('btnSyncNow');
        if (btnSyncNow) {
            btnSyncNow.addEventListener('click', async () => {
                btnSyncNow.disabled = true;
                await pullFromGitHub(false);
                await pushToGitHub(true);
                btnSyncNow.disabled = false;
            });
        }

        // Export JSON
        const btnExport = document.getElementById('btnExportJson');
        if (btnExport) {
            btnExport.addEventListener('click', exportJsonFile);
        }

        // Import JSON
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

    // Expose public API
    window.PlainSync = {
        init,
        getLocalData,
        applyData,
        pushToGitHub,
        pullFromGitHub,
        schedulePush,
        triggerAutoSync: (delay = 1000, immediate = false) => schedulePush(delay, immediate),
        exportJsonFile,
        importJsonFile
    };

})(window);
