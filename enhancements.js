/**
 * PlainReader Enhancements Module
 * Covers: PWA + Media Session + OLED/Driving Mode + Ambient Mixer + Voice Boost
 *         + Up Next Queue + Custom Importer + Second Brain (Notes Hub, Voice Note, Quote PNG, AI Companion)
 *         + Bento Stats Dashboard + Custom Tags/Ratings + Synced EPUB/PDF Progress.
 */
(function (window, document) {
    'use strict';

    const STORAGE_STATS = 'plainreader-stats';
    const STORAGE_BOOK_META = 'plainreader-book-meta';
    const STORAGE_AUDIO_QUEUE = 'plainreader-audio-queue';
    const STORAGE_READER_PROGRESS = 'plainreader-reader-progress';
    const STORAGE_CUSTOM_AUDIO = 'plainreader-custom-audio';
    const STORAGE_SMART_RESUME = 'plainreader-smart-resume';
    const STORAGE_AUDIO_PROGRESS = 'plainreader-audio-progress';
    const STORAGE_AUDIO_BOOKMARKS = 'plainreader-audio-bookmarks';
    const STORAGE_AUDIO_NOTES = 'plainreader-audio-notes';
    const STORAGE_FINISHED = 'plainreader-finished';
    const STORAGE_THEME = 'plainreader-theme';
    const STORAGE_SRS_STATE = 'plainreader-srs-state';
    const STORAGE_BOOK_AUDIO_LINKS = 'plainreader-book-audio-links';
    const STORAGE_SYNC_PIN = 'plainreader-sync-pin';
    const BOOKS_API_BASE = 'https://plainreader-sync.dinoleeht2m.workers.dev/books';

    let activeTagFilter = 'all';
    let notesHubFilter = 'all';
    let notesHubSearch = '';
    let notesFlashcardOpen = false;
    let cachedCloudR2Books = [];
    let cachedCloudR2Bytes = 0;
    let cachedCloudR2Max = 9 * 1024 * 1024 * 1024;
    let r2TabFilterStatus = 'all';
    let r2TabSearch = '';
    let wakeLockSentinel = null;
    let listeningSecondsBuffer = 0;
    let lastTickTimestamp = 0;
    let flashbackOffset = 0;

    // Web Audio API states (Multi-Layer 12-Sound Mixer + Voice Boost)
    let ambientCtx = null;
    let ambientMasterGain = null;
    let ambientVolume = 0.35;
    const activeAmbientLayers = new Map();
    const AMBIENT_LABELS = {
        brown: '🟫 Brown Noise',
        pink: '🩷 Pink Noise',
        rain: '🌧️ Mưa rơi',
        fireplace: '🔥 Lò sưởi',
        ocean: '🌊 Sóng biển',
        cafe: '☕ Quán cà phê',
        train: '🚆 Tàu hỏa đêm',
        forest: '🌲 Gió rừng đêm',
        piano: '🎹 Piano êm',
        lofi: '🎧 Lo-Fi Chill',
        zen: '🎋 Chuông Zen',
        alpha: '🧠 Sóng Alpha 10Hz'
    };
    const AMBIENT_PRESETS = {
        focus: { name: 'Tập trung đọc', layers: { brown: 0.55, piano: 0.45 } },
        rainy: { name: 'Đêm mưa', layers: { rain: 0.55, piano: 0.5, fireplace: 0.3 } },
        train: { name: 'Tàu đêm', layers: { train: 0.65, rain: 0.35 } },
        sleep: { name: 'Trước ngủ', layers: { pink: 0.4, zen: 0.45, forest: 0.35 } }
    };

    let voiceCtx = null;
    let voiceSourceNode = null;
    let voiceBoostEnabled = false;
    let voiceHighpass = null;
    let voicePeaking = null;
    let voiceCompressor = null;

    function bridge() {
        return window.PlainReaderBridge || null;
    }

    function loadJSON(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch (e) {
            return fallback;
        }
    }

    function saveJSON(key, val, sync = false) {
        try {
            localStorage.setItem(key, JSON.stringify(val));
            if (sync && window.PlainSync && typeof window.PlainSync.triggerAutoSync === 'function') {
                window.PlainSync.triggerAutoSync();
            }
        } catch (e) {
            console.warn('Storage save warning:', key, e);
        }
    }

    function esc(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function toast(msg) {
        const b = bridge();
        if (b && typeof b.showToast === 'function') b.showToast(msg);
    }

    function fmtTime(sec) {
        const b = bridge();
        if (b && typeof b.formatTime === 'function') return b.formatTime(sec);
        const s = Math.max(0, Math.floor(sec || 0));
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const r = s % 60;
        const pad = n => String(n).padStart(2, '0');
        return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
    }

    function todayKey(dateObj = new Date()) {
        const y = dateObj.getFullYear();
        const m = String(dateObj.getMonth() + 1).padStart(2, '0');
        const d = String(dateObj.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    // =========================================================================
    // 1. PWA Service Worker & OLED Pure Black Toggle
    // =========================================================================
    function initPWA() {
        if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
            navigator.serviceWorker.register('./sw.js').catch((err) => {
                console.log('SW registration note:', err.message);
            });
        }
    }

    function initOledToggle() {
        const headerNav = document.querySelector('.header-nav');
        const themeBtn = document.getElementById('btnThemeToggle');
        if (!headerNav || !themeBtn || document.getElementById('btnOledToggle')) return;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'btnOledToggle';
        btn.className = 'nav-oled-btn';
        btn.title = 'Chế độ Nền đen thuần OLED (tiết kiệm pin iPhone)';
        btn.textContent = 'OLED';
        if (document.documentElement.getAttribute('data-theme') === 'oled') {
            btn.classList.add('active');
        }

        btn.addEventListener('click', () => {
            const cur = document.documentElement.getAttribute('data-theme') || 'dark';
            const next = cur === 'oled' ? 'dark' : 'oled';
            document.documentElement.setAttribute('data-theme', next);
            localStorage.setItem(STORAGE_THEME, next);
            btn.classList.toggle('active', next === 'oled');
            toast(next === 'oled' ? '🖤 Đã bật nền đen thuần OLED' : '🌙 Đã trở về giao diện Tối mặc định');
            if (window.PlainSync && typeof window.PlainSync.schedulePush === 'function') {
                window.PlainSync.schedulePush();
            }
        });

        headerNav.insertBefore(btn, themeBtn);

        const syncOledClass = () => {
            btn.classList.toggle('active', document.documentElement.getAttribute('data-theme') === 'oled');
        };
        new MutationObserver(syncOledClass).observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['data-theme']
        });
    }

    // =========================================================================
    // 2. Media Session API (Lock Screen & Dynamic Island Controls)
    // =========================================================================
    function updateMediaSession(detail) {
        if (!('mediaSession' in navigator)) return;
        const b = bridge();
        const state = detail || (b ? b.getState() : null);
        if (!state || !state.title) return;

        try {
            const cover = state.cover || 'icon-192.png';
            navigator.mediaSession.metadata = new MediaMetadata({
                title: state.trackTitle || state.title,
                artist: state.author || 'PlainReader',
                album: state.title,
                artwork: [
                    { src: cover, sizes: '192x192', type: 'image/png' },
                    { src: cover, sizes: '512x512', type: 'image/png' }
                ]
            });
            navigator.mediaSession.playbackState = state.isPlaying ? 'playing' : 'paused';

            if (typeof navigator.mediaSession.setPositionState === 'function') {
                const dur = Number(state.duration);
                const pos = Number(state.currentTime);
                if (Number.isFinite(dur) && dur > 0 && Number.isFinite(pos) && pos >= 0) {
                    navigator.mediaSession.setPositionState({
                        duration: dur,
                        playbackRate: b && b.audioElement ? (b.audioElement.playbackRate || 1) : 1,
                        position: Math.min(pos, dur)
                    });
                }
            }
        } catch (e) { /* Ignore unsupported browsers */ }
    }

    function initMediaSessionHandlers() {
        if (!('mediaSession' in navigator)) return;
        const safeSet = (action, fn) => {
            try { navigator.mediaSession.setActionHandler(action, fn); } catch (e) {}
        };
        safeSet('play', () => bridge()?.togglePlay?.());
        safeSet('pause', () => bridge()?.togglePlay?.());
        safeSet('seekbackward', (d) => bridge()?.seekBy?.(-(d?.seekOffset || 15)));
        safeSet('seekforward', (d) => bridge()?.seekBy?.(d?.seekOffset || 15));
        safeSet('previoustrack', () => bridge()?.playPrev?.());
        safeSet('nexttrack', () => bridge()?.playNext?.());
        safeSet('seekto', (d) => {
            if (d && typeof d.seekTime === 'number') bridge()?.seekTo?.(d.seekTime);
        });
    }

    // =========================================================================
    // 3. Inject Dynamic Modals & Overlays
    // =========================================================================
    function injectEnhancementModals() {
        const root = document.getElementById('enhancementsModalsRoot');
        if (!root || document.getElementById('drivingModeOverlay')) return;

        root.innerHTML = `
            <!-- Driving / Bedtime Pure OLED Fullscreen Overlay -->
            <div id="drivingModeOverlay" class="driving-overlay" style="display:none;">
                <div class="driving-top-bar">
                    <span class="driving-badge">🚗 CHẾ ĐỘ LÁI XE / ĐI NGỦ (OLED)</span>
                    <button type="button" id="btnCloseDrivingMode" class="driving-close-btn">✕ Đóng</button>
                </div>
                <div class="driving-center-info">
                    <img id="drivingCover" class="driving-cover" src="icon-192.png" alt="Cover">
                    <h2 id="drivingTitle" class="driving-title">Chưa phát sách nào</h2>
                    <p id="drivingTrack" class="driving-track">—</p>
                    <div id="drivingTime" class="driving-time">00:00 / 00:00</div>
                </div>
                <div class="driving-controls-grid">
                    <button type="button" id="btnDrivingRewind" class="driving-btn">⏪ 15s</button>
                    <button type="button" id="btnDrivingPrev" class="driving-btn">⏮ Chương</button>
                    <button type="button" id="btnDrivingForward" class="driving-btn">15s ⏩</button>
                    <button type="button" id="btnDrivingPlay" class="driving-btn primary">▶ PHÁT / TẠM DỪNG</button>
                    <button type="button" id="btnDrivingNext" class="driving-btn" style="grid-column: span 3; min-height: 58px;">⏭ Chương tiếp theo</button>
                </div>
            </div>

            <!-- Pro Audio Tools Modal (Ambient Mixer, Voice Boost, Smart Resume, Queue) -->
            <div id="audioToolsModal" class="modal-overlay" style="display:none;">
                <div class="modal-card enhance-modal-card">
                    <button type="button" class="modal-close" id="btnCloseAudioTools" title="Đóng">&times;</button>
                    <h3 class="enhance-modal-title">🎛️ Công Cụ Âm Thanh Pro</h3>

                    <div class="enhance-section-card">
                        <div class="enhance-row-between">
                            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                                <strong>🌧️ Trộn Âm Thanh Nền (Nhiều lớp)</strong>
                                <span id="ambientActiveCount" class="ambient-count-pill">Đang tắt</span>
                            </div>
                            <button type="button" id="btnStopAmbient" class="enhance-switch-btn">Tắt hết</button>
                        </div>
                        <div class="ambient-presets-row">
                            <button type="button" class="ambient-preset-btn" data-ambient-preset="focus">🎯 Tập trung đọc</button>
                            <button type="button" class="ambient-preset-btn" data-ambient-preset="rainy">🌧️ Đêm mưa</button>
                            <button type="button" class="ambient-preset-btn" data-ambient-preset="train">🚂 Tàu đêm</button>
                            <button type="button" class="ambient-preset-btn" data-ambient-preset="sleep">😴 Trước ngủ</button>
                        </div>
                        <div class="ambient-chips-grid">
                            <div class="ambient-layer-card" data-ambient-card="brown"><button type="button" class="ambient-chip-btn" data-ambient="brown">🟫 Brown Noise</button><input type="range" class="ambient-layer-slider" data-ambient-vol="brown" min="0.05" max="1" step="0.05" value="0.6"></div>
                            <div class="ambient-layer-card" data-ambient-card="pink"><button type="button" class="ambient-chip-btn" data-ambient="pink">🩷 Pink Noise</button><input type="range" class="ambient-layer-slider" data-ambient-vol="pink" min="0.05" max="1" step="0.05" value="0.55"></div>
                            <div class="ambient-layer-card" data-ambient-card="rain"><button type="button" class="ambient-chip-btn" data-ambient="rain">🌧️ Mưa rơi</button><input type="range" class="ambient-layer-slider" data-ambient-vol="rain" min="0.05" max="1" step="0.05" value="0.6"></div>
                            <div class="ambient-layer-card" data-ambient-card="fireplace"><button type="button" class="ambient-chip-btn" data-ambient="fireplace">🔥 Lò sưởi</button><input type="range" class="ambient-layer-slider" data-ambient-vol="fireplace" min="0.05" max="1" step="0.05" value="0.6"></div>
                            <div class="ambient-layer-card" data-ambient-card="ocean"><button type="button" class="ambient-chip-btn" data-ambient="ocean">🌊 Sóng biển</button><input type="range" class="ambient-layer-slider" data-ambient-vol="ocean" min="0.05" max="1" step="0.05" value="0.6"></div>
                            <div class="ambient-layer-card" data-ambient-card="cafe"><button type="button" class="ambient-chip-btn" data-ambient="cafe">☕ Quán cà phê</button><input type="range" class="ambient-layer-slider" data-ambient-vol="cafe" min="0.05" max="1" step="0.05" value="0.55"></div>
                            <div class="ambient-layer-card" data-ambient-card="train"><button type="button" class="ambient-chip-btn" data-ambient="train">🚆 Tàu hỏa đêm</button><input type="range" class="ambient-layer-slider" data-ambient-vol="train" min="0.05" max="1" step="0.05" value="0.65"></div>
                            <div class="ambient-layer-card" data-ambient-card="forest"><button type="button" class="ambient-chip-btn" data-ambient="forest">🌲 Gió rừng đêm</button><input type="range" class="ambient-layer-slider" data-ambient-vol="forest" min="0.05" max="1" step="0.05" value="0.6"></div>
                            <div class="ambient-layer-card" data-ambient-card="piano"><button type="button" class="ambient-chip-btn" data-ambient="piano">🎹 Piano êm</button><input type="range" class="ambient-layer-slider" data-ambient-vol="piano" min="0.05" max="1" step="0.05" value="0.65"></div>
                            <div class="ambient-layer-card" data-ambient-card="lofi"><button type="button" class="ambient-chip-btn" data-ambient="lofi">🎧 Lo-Fi Chill</button><input type="range" class="ambient-layer-slider" data-ambient-vol="lofi" min="0.05" max="1" step="0.05" value="0.6"></div>
                            <div class="ambient-layer-card" data-ambient-card="zen"><button type="button" class="ambient-chip-btn" data-ambient="zen">🎋 Chuông Zen</button><input type="range" class="ambient-layer-slider" data-ambient-vol="zen" min="0.05" max="1" step="0.05" value="0.55"></div>
                            <div class="ambient-layer-card" data-ambient-card="alpha"><button type="button" class="ambient-chip-btn" data-ambient="alpha">🧠 Sóng Alpha 10Hz</button><input type="range" class="ambient-layer-slider" data-ambient-vol="alpha" min="0.05" max="1" step="0.05" value="0.5"></div>
                        </div>
                        <div class="enhance-row-between">
                            <span style="font-size:0.8rem;color:var(--text-secondary);">Âm lượng tổng:</span>
                            <input type="range" id="ambientVolumeSlider" min="0" max="1" step="0.02" value="0.35" style="flex:1;max-width:220px;">
                        </div>
                    </div>

                    <div class="enhance-section-card">
                        <div class="enhance-row-between">
                            <div>
                                <strong>🎙️ Tăng Rõ Giọng Đọc (Voice Boost)</strong>
                                <div style="font-size:0.76rem;color:var(--text-secondary);">Lọc tiếng ù/rè & cân bằng âm lượng giọng nói (Archive / MP3)</div>
                            </div>
                            <button type="button" id="btnToggleVoiceBoost" class="enhance-switch-btn">Đang tắt</button>
                        </div>
                        <div class="enhance-row-between">
                            <div>
                                <strong>⏪ Smart Resume (Tự lùi 7 giây)</strong>
                                <div style="font-size:0.76rem;color:var(--text-secondary);">Tự động tua lùi nhẹ khi quay lại nghe tiếp sau hơn 5 phút</div>
                            </div>
                            <button type="button" id="btnToggleSmartResume" class="enhance-switch-btn on">Đang bật</button>
                        </div>
                    </div>

                    <div class="enhance-section-card">
                        <div class="enhance-row-between">
                            <strong>📜 Hàng đợi phát tiếp theo (<span id="queueCountLabel">0</span>)</strong>
                            <button type="button" id="btnClearQueue" class="enhance-switch-btn">Xóa hàng đợi</button>
                        </div>
                        <div id="audioQueueList" style="display:flex;flex-direction:column;gap:6px;"></div>
                    </div>
                </div>
            </div>

            <!-- Custom Audio Importer Modal (YouTube / MP3 & RSS / Local File) -->
            <div id="importAudioModal" class="modal-overlay" style="display:none;">
                <div class="modal-card enhance-modal-card">
                    <button type="button" class="modal-close" id="btnCloseImportAudio" title="Đóng">&times;</button>
                    <h3 class="enhance-modal-title">➕ Thêm Sách Nói / Podcast Cá Nhân</h3>

                    <div class="import-tabs-row">
                        <button type="button" class="import-tab-btn active" data-import-tab="youtube">▶️ Link YouTube</button>
                        <button type="button" class="import-tab-btn" data-import-tab="rss">🔗 Link MP3 / RSS</button>
                        <button type="button" class="import-tab-btn" data-import-tab="local">📁 File trên máy</button>
                    </div>

                    <div id="importPaneYoutube" class="enhance-section-card">
                        <label style="font-size:0.82rem;font-weight:600;">Dán link video hoặc playlist/ID YouTube:</label>
                        <input type="url" id="importYtUrl" class="enhance-input" placeholder="https://www.youtube.com/watch?v=...">
                        <input type="text" id="importYtTitle" class="enhance-input" placeholder="Tên sách (để trống để tự động lấy từ YouTube)">
                        <button type="button" id="btnSubmitImportYt" class="enhance-primary-btn">▶️ Lưu & Phát ngay</button>
                    </div>

                    <div id="importPaneRss" class="enhance-section-card" style="display:none;">
                        <label style="font-size:0.82rem;font-weight:600;">Dán link trực tiếp file MP3/M4A hoặc link Podcast RSS (.xml):</label>
                        <input type="url" id="importRssUrl" class="enhance-input" placeholder="https://.../audiobook.mp3 hoặc .../feed.xml">
                        <input type="text" id="importRssTitle" class="enhance-input" placeholder="Tên sách / Podcast (tuỳ chọn)">
                        <button type="button" id="btnSubmitImportRss" class="enhance-primary-btn">🔗 Nhập & Phát ngay</button>
                    </div>

                    <div id="importPaneLocal" class="enhance-section-card" style="display:none;">
                        <label style="font-size:0.82rem;font-weight:600;">Chọn 1 hoặc nhiều file âm thanh (MP3, M4A, M4B, WAV) trên thiết bị:</label>
                        <input type="text" id="importLocalTitle" class="enhance-input" placeholder="Tên bộ sách (tuỳ chọn)">
                        <input type="file" id="importLocalFiles" accept="audio/*" multiple class="enhance-input">
                        <button type="button" id="btnSubmitImportLocal" class="enhance-primary-btn">🎧 Mở trình phát ngay</button>
                    </div>
                </div>
            </div>

            <!-- AI Book Companion Modal -->
            <div id="aiCompanionModal" class="modal-overlay" style="display:none;">
                <div class="modal-card enhance-modal-card">
                    <button type="button" class="modal-close" id="btnCloseAiCompanion" title="Đóng">&times;</button>
                    <h3 class="enhance-modal-title">✨ AI Đồng Hành Cùng Sách</h3>
                    <div id="aiCompanionBookMeta" style="font-size:0.84rem;color:var(--text-secondary);"></div>

                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                        <button type="button" id="btnAiRecap" class="enhance-primary-btn" style="flex:1 1 160px;">⏪ Nhắc lại không spoil</button>
                        <button type="button" id="btnAiKeyTakeaways" class="enhance-primary-btn" style="flex:1 1 160px;">💡 5 Ý chính cốt lõi</button>
                    </div>

                    <div style="display:flex;gap:8px;">
                        <input type="text" id="aiCompanionInput" class="enhance-input" placeholder="Hỏi AI về nhân vật, khái niệm hoặc nội dung sách..." style="flex:1;">
                        <button type="button" id="btnAiCompanionAsk" class="enhance-primary-btn">Hỏi</button>
                    </div>

                    <div id="aiCompanionOutput" class="ai-companion-response">Chọn một nút phía trên hoặc đặt câu hỏi để AI hỗ trợ bạn ngay.</div>
                </div>
            </div>

            <!-- Quote Card PNG Generator Modal -->
            <div id="quoteCardModal" class="modal-overlay" style="display:none;">
                <div class="modal-card enhance-modal-card">
                    <button type="button" class="modal-close" id="btnCloseQuoteCard" title="Đóng">&times;</button>
                    <h3 class="enhance-modal-title">🖼️ Thẻ Trích Dẫn (Quote Card)</h3>
                    <canvas id="quoteCardCanvas" width="1080" height="1080" style="display:none;"></canvas>
                    <img id="quoteCardPreviewImg" class="quote-canvas-preview" src="" alt="Quote Preview">
                    <div style="display:flex;justify-content:center;gap:10px;">
                        <button type="button" id="btnDownloadQuotePng" class="enhance-primary-btn">⬇️ Tải ảnh PNG (1080x1080)</button>
                    </div>
                </div>
            </div>
        `;
    }

    // =========================================================================
    // 4. Driving / Bedtime OLED Mode
    // =========================================================================
    async function requestScreenWakeLock() {
        try {
            if ('wakeLock' in navigator) {
                wakeLockSentinel = await navigator.wakeLock.request('screen');
            }
        } catch (e) { /* Ignore */ }
    }

    function releaseScreenWakeLock() {
        if (wakeLockSentinel) {
            try { wakeLockSentinel.release(); } catch (e) {}
            wakeLockSentinel = null;
        }
    }

    function syncDrivingUI(detail) {
        const overlay = document.getElementById('drivingModeOverlay');
        if (!overlay || overlay.style.display === 'none') return;
        const b = bridge();
        const s = detail || (b ? b.getState() : null);
        if (!s) return;

        const coverEl = document.getElementById('drivingCover');
        const titleEl = document.getElementById('drivingTitle');
        const trackEl = document.getElementById('drivingTrack');
        const timeEl = document.getElementById('drivingTime');
        const playBtn = document.getElementById('btnDrivingPlay');

        if (coverEl) coverEl.src = s.cover || 'icon-192.png';
        if (titleEl) titleEl.textContent = s.title || 'Chưa phát sách nào';
        if (trackEl) trackEl.textContent = s.trackTitle || '—';
        if (timeEl) timeEl.textContent = `${fmtTime(s.currentTime)} / ${fmtTime(s.duration)}`;
        if (playBtn) playBtn.textContent = s.isPlaying ? '⏸ TẠM DỪNG' : '▶ TIẾP TỤC PHÁT';
    }

    function bindDrivingEvents() {
        const btnOpen = document.getElementById('btnPlayerDrivingMode');
        const overlay = document.getElementById('drivingModeOverlay');
        const btnClose = document.getElementById('btnCloseDrivingMode');
        if (!overlay) return;

        if (btnOpen) {
            btnOpen.addEventListener('click', () => {
                overlay.style.display = 'flex';
                syncDrivingUI();
                requestScreenWakeLock();
            });
        }
        if (btnClose) {
            btnClose.addEventListener('click', () => {
                overlay.style.display = 'none';
                releaseScreenWakeLock();
            });
        }
        document.getElementById('btnDrivingPlay')?.addEventListener('click', () => bridge()?.togglePlay?.());
        document.getElementById('btnDrivingRewind')?.addEventListener('click', () => bridge()?.seekBy?.(-15));
        document.getElementById('btnDrivingForward')?.addEventListener('click', () => bridge()?.seekBy?.(15));
        document.getElementById('btnDrivingPrev')?.addEventListener('click', () => bridge()?.playPrev?.());
        document.getElementById('btnDrivingNext')?.addEventListener('click', () => bridge()?.playNext?.());
    }

    // =========================================================================
    // 5. Ambient Sound Mixer (Multi-Layer 12 Sounds) & Voice Boost & Smart Resume
    // =========================================================================
    function createNoiseBuffer(ctx, seconds = 4, kind = 'brown') {
        const bufferSize = ctx.sampleRate * seconds;
        const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        if (kind === 'pink') {
            let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
            for (let i = 0; i < bufferSize; i++) {
                const white = Math.random() * 2 - 1;
                b0 = 0.99886 * b0 + white * 0.0555179;
                b1 = 0.99332 * b1 + white * 0.0750759;
                b2 = 0.96900 * b2 + white * 0.1538520;
                b3 = 0.86650 * b3 + white * 0.3104856;
                b4 = 0.55000 * b4 + white * 0.5329522;
                b5 = -0.7616 * b5 - white * 0.0168980;
                data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
                b6 = white * 0.115926;
            }
        } else {
            let lastOut = 0;
            const stepCoeff = kind === 'deep-brown' ? 0.02 : 0.04;
            for (let i = 0; i < bufferSize; i++) {
                const white = Math.random() * 2 - 1;
                data[i] = (lastOut + stepCoeff * white) / (1 + stepCoeff);
                lastOut = data[i];
                if (kind === 'deep-brown') data[i] *= 1.8;
            }
        }
        return buffer;
    }

    function ensureAmbientContext() {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        if (!ambientCtx) ambientCtx = new AudioCtx();
        if (ambientCtx.state === 'suspended') ambientCtx.resume();
        if (!ambientMasterGain) {
            ambientMasterGain = ambientCtx.createGain();
            ambientMasterGain.gain.value = ambientVolume;
            ambientMasterGain.connect(ambientCtx.destination);
        }
        return ambientCtx;
    }

    function syncAmbientUI() {
        const countEl = document.getElementById('ambientActiveCount');
        if (countEl) {
            countEl.textContent = activeAmbientLayers.size > 0
                ? `Đang trộn ${activeAmbientLayers.size} lớp`
                : 'Đang tắt';
        }
        document.querySelectorAll('.ambient-layer-card[data-ambient-card]').forEach((card) => {
            const type = card.dataset.ambientCard;
            const layer = activeAmbientLayers.get(type);
            card.classList.toggle('active', Boolean(layer));
            const btn = card.querySelector('.ambient-chip-btn');
            if (btn) btn.classList.toggle('active', Boolean(layer));
            const slider = card.querySelector('.ambient-layer-slider');
            if (slider && layer) slider.value = String(layer.level);
        });
    }

    function stopAmbientLayer(type) {
        const entry = activeAmbientLayers.get(type);
        if (!entry) return;
        activeAmbientLayers.delete(type);
        (entry.timers || []).forEach((tid) => clearInterval(tid));
        (entry.nodes || []).forEach((n) => {
            try { if (typeof n.stop === 'function') n.stop(); } catch (e) {}
            try { if (typeof n.disconnect === 'function') n.disconnect(); } catch (e) {}
        });
        try { entry.gainNode?.disconnect(); } catch (e) {}
    }

    function stopAmbientSound(quiet = false) {
        Array.from(activeAmbientLayers.keys()).forEach((k) => stopAmbientLayer(k));
        document.querySelectorAll('.ambient-preset-btn').forEach((b) => b.classList.remove('active'));
        syncAmbientUI();
        if (!quiet) toast('🔇 Đã tắt toàn bộ âm thanh nền');
    }

    function createAmbientLayer(ctx, type, layerGain) {
        const nodes = [];
        const timers = [];

        if (type === 'piano') {
            const pianoBus = ctx.createBiquadFilter();
            pianoBus.type = 'lowpass';
            pianoBus.frequency.value = 1850;
            pianoBus.connect(layerGain);

            const delayL = ctx.createDelay(1.0);
            delayL.delayTime.value = 0.38;
            const delayR = ctx.createDelay(1.0);
            delayR.delayTime.value = 0.57;
            const fbFilter = ctx.createBiquadFilter();
            fbFilter.type = 'lowpass';
            fbFilter.frequency.value = 950;
            const fbGain = ctx.createGain();
            fbGain.gain.value = 0.26;
            const wetGain = ctx.createGain();
            wetGain.gain.value = 0.42;

            pianoBus.connect(delayL);
            delayL.connect(delayR);
            delayR.connect(fbFilter);
            fbFilter.connect(fbGain);
            fbGain.connect(delayL);
            fbFilter.connect(wetGain);
            wetGain.connect(layerGain);
            nodes.push(pianoBus, delayL, delayR, fbFilter, fbGain, wetGain);

            const playNote = (freq, startTime, dur, vel) => {
                if (!activeAmbientLayers.has('piano')) return;
                try {
                    const osc1 = ctx.createOscillator();
                    const osc2 = ctx.createOscillator();
                    const oscH = ctx.createOscillator();
                    osc1.type = 'triangle';
                    osc1.frequency.setValueAtTime(freq, startTime);
                    osc2.type = 'sine';
                    osc2.frequency.setValueAtTime(freq * 1.0008, startTime);
                    oscH.type = 'sine';
                    oscH.frequency.setValueAtTime(freq * 2, startTime);
                    oscH.detune.setValueAtTime(1.5, startTime);

                    const nf = ctx.createBiquadFilter();
                    nf.type = 'lowpass';
                    nf.frequency.setValueAtTime(1400, startTime);
                    nf.frequency.exponentialRampToValueAtTime(420, startTime + Math.max(0.2, dur * 0.75));

                    const ng = ctx.createGain();
                    ng.gain.setValueAtTime(0.0001, startTime);
                    ng.gain.linearRampToValueAtTime(Math.min(0.22, vel), startTime + 0.02);
                    ng.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

                    const hg = ctx.createGain();
                    hg.gain.value = 0.22;

                    osc1.connect(nf);
                    osc2.connect(nf);
                    oscH.connect(hg);
                    hg.connect(nf);
                    nf.connect(ng);
                    ng.connect(pianoBus);

                    osc1.start(startTime);
                    osc2.start(startTime);
                    oscH.start(startTime);
                    const endAt = startTime + dur + 0.1;
                    osc1.stop(endAt);
                    osc2.stop(endAt);
                    oscH.stop(endAt);
                    osc1.onended = () => {
                        try { osc1.disconnect(); osc2.disconnect(); oscH.disconnect(); hg.disconnect(); nf.disconnect(); ng.disconnect(); } catch (e) {}
                    };
                } catch (e) {}
            };

            const chords = [
                [130.81, 196.00, 246.94, 293.66, 329.63],
                [110.00, 164.81, 246.94, 261.63, 329.63],
                [174.61, 220.00, 261.63, 329.63, 392.00],
                [196.00, 246.94, 293.66, 329.63, 392.00],
                [146.83, 220.00, 261.63, 329.63, 392.00],
                [174.61, 220.00, 261.63, 329.63, 440.00]
            ];
            const pent = [523.25, 587.33, 659.25, 783.99, 880.00, 493.88];
            let step = 0;
            const runMeasure = () => {
                if (!activeAmbientLayers.has('piano')) return;
                const chord = chords[step % chords.length];
                const now = ctx.currentTime + 0.05;
                chord.forEach((f, idx) => playNote(f, now + idx * 0.14 + Math.random() * 0.02, 3.8, idx === 0 ? 0.16 : 0.11));
                playNote(pent[(step * 3) % pent.length], now + 1.35, 2.3, 0.08);
                if (step % 2 === 0) playNote(pent[(step * 5 + 2) % pent.length], now + 2.65, 2.1, 0.075);
                step++;
            };
            runMeasure();
            timers.push(setInterval(runMeasure, 4200));
            return { nodes, timers };
        }

        if (type === 'lofi') {
            const bus = ctx.createBiquadFilter();
            bus.type = 'lowpass';
            bus.frequency.value = 1350;
            bus.connect(layerGain);

            const crackle = ctx.createBufferSource();
            crackle.buffer = createNoiseBuffer(ctx, 3, 'pink');
            crackle.loop = true;
            const cf = ctx.createBiquadFilter();
            cf.type = 'highpass';
            cf.frequency.value = 2200;
            const cg = ctx.createGain();
            cg.gain.value = 0.09;
            crackle.connect(cf);
            cf.connect(cg);
            cg.connect(layerGain);
            crackle.start();
            nodes.push(bus, crackle, cf, cg);

            const lofiChords = [
                [174.61, 220.00, 261.63, 329.63],
                [164.81, 196.00, 246.94, 293.66],
                [146.83, 174.61, 220.00, 261.63],
                [130.81, 164.81, 196.00, 246.94]
            ];
            let bar = 0;
            const playLofiBar = () => {
                if (!activeAmbientLayers.has('lofi')) return;
                const chord = lofiChords[bar % lofiChords.length];
                const t = ctx.currentTime + 0.05;
                chord.forEach((f, i) => {
                    const o = ctx.createOscillator();
                    o.type = i === 0 ? 'triangle' : 'sine';
                    o.frequency.setValueAtTime(f, t);
                    o.detune.setValueAtTime((Math.random() - 0.5) * 8, t);
                    const g = ctx.createGain();
                    g.gain.setValueAtTime(0.0001, t);
                    g.gain.linearRampToValueAtTime(0.08, t + 0.08);
                    g.gain.exponentialRampToValueAtTime(0.0001, t + 3.4);
                    o.connect(g);
                    g.connect(bus);
                    o.start(t);
                    o.stop(t + 3.5);
                });
                bar++;
            };
            playLofiBar();
            timers.push(setInterval(playLofiBar, 3600));
            return { nodes, timers };
        }

        if (type === 'zen') {
            const masterZen = ctx.createBiquadFilter();
            masterZen.type = 'lowpass';
            masterZen.frequency.value = 1600;
            masterZen.connect(layerGain);
            nodes.push(masterZen);

            const roots = [216, 256, 192, 288];
            let z = 0;
            const strikeBowl = () => {
                if (!activeAmbientLayers.has('zen')) return;
                const f0 = roots[z % roots.length];
                const now = ctx.currentTime + 0.05;
                [1, 2, 2.756].forEach((mult, idx) => {
                    const o = ctx.createOscillator();
                    o.type = 'sine';
                    o.frequency.setValueAtTime(f0 * mult, now);
                    const g = ctx.createGain();
                    const amp = idx === 0 ? 0.14 : (idx === 1 ? 0.06 : 0.025);
                    g.gain.setValueAtTime(0.0001, now);
                    g.gain.linearRampToValueAtTime(amp, now + 0.45);
                    g.gain.exponentialRampToValueAtTime(0.0001, now + 6.4);
                    o.connect(g);
                    g.connect(masterZen);
                    o.start(now);
                    o.stop(now + 6.5);
                });
                z++;
            };
            strikeBowl();
            timers.push(setInterval(strikeBowl, 6800));
            return { nodes, timers };
        }

        if (type === 'alpha') {
            const merger = ctx.createChannelMerger(2);
            const oscL = ctx.createOscillator();
            const oscR = ctx.createOscillator();
            oscL.type = 'sine';
            oscR.type = 'sine';
            oscL.frequency.value = 200;
            oscR.frequency.value = 210;
            const ag = ctx.createGain();
            ag.gain.value = 0.14;
            oscL.connect(merger, 0, 0);
            oscR.connect(merger, 0, 1);
            merger.connect(ag);
            ag.connect(layerGain);
            oscL.start();
            oscR.start();
            nodes.push(oscL, oscR, merger, ag);
            return { nodes, timers };
        }

        const bufKind = type === 'brown' ? 'deep-brown' : (type === 'pink' ? 'pink' : 'brown');
        const src = ctx.createBufferSource();
        src.buffer = createNoiseBuffer(ctx, 4, bufKind);
        src.loop = true;

        const filter = ctx.createBiquadFilter();
        if (type === 'brown') {
            filter.type = 'lowpass';
            filter.frequency.value = 260;
        } else if (type === 'pink') {
            filter.type = 'lowpass';
            filter.frequency.value = 1800;
        } else if (type === 'rain') {
            filter.type = 'bandpass';
            filter.frequency.value = 1200;
            filter.Q.value = 0.6;
        } else if (type === 'fireplace') {
            filter.type = 'lowpass';
            filter.frequency.value = 420;
            const lfo = ctx.createOscillator();
            const lg = ctx.createGain();
            lfo.frequency.value = 1.6;
            lg.gain.value = 110;
            lfo.connect(lg);
            lg.connect(filter.frequency);
            lfo.start();
            nodes.push(lfo, lg);
        } else if (type === 'ocean') {
            filter.type = 'lowpass';
            filter.frequency.value = 650;
            const lfo = ctx.createOscillator();
            const lfoGain = ctx.createGain();
            lfo.frequency.value = 0.14;
            lfoGain.gain.value = 260;
            lfo.connect(lfoGain);
            lfoGain.connect(filter.frequency);
            lfo.start();
            nodes.push(lfo, lfoGain);
        } else if (type === 'train') {
            filter.type = 'lowpass';
            filter.frequency.value = 180;
            const playClack = () => {
                if (!activeAmbientLayers.has('train')) return;
                const t = ctx.currentTime + 0.03;
                [0, 0.22].forEach((off) => {
                    const o = ctx.createOscillator();
                    o.type = 'triangle';
                    o.frequency.setValueAtTime(72, t + off);
                    o.frequency.exponentialRampToValueAtTime(38, t + off + 0.09);
                    const g = ctx.createGain();
                    g.gain.setValueAtTime(0.0001, t + off);
                    g.gain.linearRampToValueAtTime(0.08, t + off + 0.015);
                    g.gain.exponentialRampToValueAtTime(0.0001, t + off + 0.11);
                    o.connect(g);
                    g.connect(layerGain);
                    o.start(t + off);
                    o.stop(t + off + 0.12);
                });
            };
            playClack();
            timers.push(setInterval(playClack, 1450));
        } else if (type === 'forest') {
            filter.type = 'bandpass';
            filter.frequency.value = 520;
            filter.Q.value = 1.4;
            const lfo = ctx.createOscillator();
            const lg = ctx.createGain();
            lfo.frequency.value = 0.08;
            lg.gain.value = 220;
            lfo.connect(lg);
            lg.connect(filter.frequency);
            lfo.start();
            nodes.push(lfo, lg);
        } else {
            // cafe
            filter.type = 'bandpass';
            filter.frequency.value = 720;
            filter.Q.value = 0.9;
        }

        src.connect(filter);
        filter.connect(layerGain);
        src.start();
        nodes.push(src, filter);
        return { nodes, timers };
    }

    function startAmbientLayer(type, customLevel = null) {
        const ctx = ensureAmbientContext();
        if (!ctx) {
            toast('Trình duyệt không hỗ trợ bộ trộn âm thanh nền');
            return;
        }
        if (activeAmbientLayers.has(type)) {
            if (typeof customLevel === 'number') {
                const entry = activeAmbientLayers.get(type);
                entry.level = customLevel;
                if (entry.gainNode) entry.gainNode.gain.value = customLevel;
                syncAmbientUI();
            }
            return;
        }
        const slider = document.querySelector(`.ambient-layer-slider[data-ambient-vol="${type}"]`);
        const level = typeof customLevel === 'number'
            ? customLevel
            : (slider ? parseFloat(slider.value) || 0.6 : 0.6);

        const layerGain = ctx.createGain();
        layerGain.gain.value = level;
        layerGain.connect(ambientMasterGain);

        const built = createAmbientLayer(ctx, type, layerGain);
        activeAmbientLayers.set(type, {
            type,
            gainNode: layerGain,
            nodes: built.nodes || [],
            timers: built.timers || [],
            level
        });
        syncAmbientUI();
    }

    function startAmbientSound(type) {
        document.querySelectorAll('.ambient-preset-btn').forEach((b) => b.classList.remove('active'));
        if (activeAmbientLayers.has(type)) {
            stopAmbientLayer(type);
            syncAmbientUI();
            toast(`🔇 Đã tắt lớp ${AMBIENT_LABELS[type] || type}`);
            return;
        }
        startAmbientLayer(type);
        toast(`🎶 Đã bật thêm ${AMBIENT_LABELS[type] || type}`);
    }

    function applyAmbientPreset(presetKey) {
        const preset = AMBIENT_PRESETS[presetKey];
        if (!preset) return;
        stopAmbientSound(true);
        Object.entries(preset.layers).forEach(([type, level]) => {
            startAmbientLayer(type, level);
        });
        document.querySelectorAll('.ambient-preset-btn').forEach((b) => {
            b.classList.toggle('active', b.dataset.ambientPreset === presetKey);
        });
        toast(`✨ Đã bật preset "${preset.name}"`);
    }

    async function probeAudioCorsSupport(url) {
        if (!url || url.startsWith('blob:') || url.startsWith('data:') || url.startsWith(window.location.origin)) {
            return true;
        }
        try {
            const r = await fetch(url, { method: 'HEAD', mode: 'cors' });
            if (r.ok || r.type === 'cors') return true;
        } catch (e) {}
        try {
            const r2 = await fetch(url, { method: 'GET', mode: 'cors', headers: { Range: 'bytes=0-0' } });
            if (r2.ok || r2.status === 206 || r2.type === 'cors') return true;
        } catch (e) {}
        return false;
    }

    async function toggleVoiceBoost() {
        const b = bridge();
        const el = b ? b.audioElement : null;
        if (!el) return;

        const btn = document.getElementById('btnToggleVoiceBoost');
        if (voiceBoostEnabled) {
            voiceBoostEnabled = false;
            try {
                if (voiceSourceNode && voiceCtx) {
                    voiceSourceNode.disconnect();
                    voiceHighpass?.disconnect();
                    voicePeaking?.disconnect();
                    voiceCompressor?.disconnect();
                    voiceSourceNode.connect(voiceCtx.destination);
                }
            } catch (e) {}
            if (btn) {
                btn.classList.remove('on');
                btn.textContent = 'Đang tắt';
            }
            toast('🎙️ Đã tắt Voice Boost');
            return;
        }

        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) {
                toast('Trình duyệt không hỗ trợ Voice Boost');
                return;
            }
            if (!voiceSourceNode && el.src && /^https?:/i.test(el.src)) {
                const corsOk = await probeAudioCorsSupport(el.src);
                if (!corsOk) {
                    toast('⚠️ Máy chủ audio hiện tại không mở CORS nên trình duyệt không cho lọc Voice Boost');
                    return;
                }
                if (el.crossOrigin !== 'anonymous') {
                    const savedTime = el.currentTime || 0;
                    const wasPlaying = !el.paused;
                    const savedSrc = el.src;
                    el.crossOrigin = 'anonymous';
                    el.src = savedSrc;
                    try { el.currentTime = savedTime; } catch (e) {}
                    if (wasPlaying) el.play().catch(() => {});
                }
            }

            if (!voiceCtx) voiceCtx = new AudioCtx();
            if (voiceCtx.state === 'suspended') await voiceCtx.resume();

            if (!voiceSourceNode) {
                voiceSourceNode = voiceCtx.createMediaElementSource(el);
                voiceHighpass = voiceCtx.createBiquadFilter();
                voiceHighpass.type = 'highpass';
                voiceHighpass.frequency.value = 120;

                voicePeaking = voiceCtx.createBiquadFilter();
                voicePeaking.type = 'peaking';
                voicePeaking.frequency.value = 2800;
                voicePeaking.Q.value = 1.0;
                voicePeaking.gain.value = 5.5;

                voiceCompressor = voiceCtx.createDynamicsCompressor();
                voiceCompressor.threshold.value = -22;
                voiceCompressor.ratio.value = 4;
            }

            voiceSourceNode.disconnect();
            voiceSourceNode.connect(voiceHighpass);
            voiceHighpass.connect(voicePeaking);
            voicePeaking.connect(voiceCompressor);
            voiceCompressor.connect(voiceCtx.destination);

            voiceBoostEnabled = true;
            if (btn) {
                btn.classList.add('on');
                btn.textContent = 'Đang bật';
            }
            toast('🎙️ Đã bật Voice Boost lọc nhiễu & tăng rõ giọng');
        } catch (err) {
            console.warn('Voice boost CORS/init notice:', err);
            toast('⚠️ Nguồn audio hiện tại không hỗ trợ lọc Web Audio CORS');
        }
    }

    // Queue management
    function getQueue() {
        const q = loadJSON(STORAGE_AUDIO_QUEUE, []);
        return Array.isArray(q) ? q : [];
    }

    function saveQueue(q) {
        saveJSON(STORAGE_AUDIO_QUEUE, q, true);
        renderQueueList();
    }

    function addToQueue(item) {
        if (!item || !item.identifier) return;
        const q = getQueue();
        if (q.some(x => x.identifier === item.identifier)) {
            toast('Cuốn này đã nằm trong Hàng đợi');
            return;
        }
        q.push({
            identifier: item.identifier,
            title: item.title,
            author: item.author || '',
            cover: item.cover || '',
            type: item.type || 'archive',
            videoId: item.videoId || '',
            trackIndex: item.trackIndex || 0,
            currentTime: item.currentTime || 0,
            tracks: item.tracks || undefined
        });
        saveQueue(q);
        toast(`➕ Đã thêm "${item.title}" vào Hàng đợi`);
    }

    function renderQueueList() {
        const listEl = document.getElementById('audioQueueList');
        const countEl = document.getElementById('queueCountLabel');
        if (!listEl) return;
        const q = getQueue();
        if (countEl) countEl.textContent = q.length;

        if (q.length === 0) {
            listEl.innerHTML = '<div style="font-size:0.8rem;color:var(--text-muted);padding:6px 0;">Hàng đợi trống. Bấm "+ Hàng đợi" ở bất kỳ sách nào ngoài trang Đang nghe.</div>';
            return;
        }

        listEl.innerHTML = '';
        q.forEach((item, idx) => {
            const row = document.createElement('div');
            row.className = 'queue-item-row';
            row.innerHTML = `
                <span class="queue-item-title">${idx + 1}. ${esc(item.title)}</span>
                <button type="button" class="card-queue-btn" data-qplay="${idx}" title="Phát ngay">▶</button>
                <button type="button" class="card-queue-btn" data-qup="${idx}" title="Đẩy lên">↑</button>
                <button type="button" class="card-queue-btn" data-qdel="${idx}" title="Bỏ">✕</button>
            `;
            listEl.appendChild(row);
        });

        listEl.querySelectorAll('[data-qplay]').forEach(btn => {
            btn.addEventListener('click', () => {
                const idx = parseInt(btn.dataset.qplay, 10);
                const qNow = getQueue();
                const picked = qNow.splice(idx, 1)[0];
                saveQueue(qNow);
                document.getElementById('audioToolsModal').style.display = 'none';
                if (picked) bridge()?.openPlayerForHistoryItem?.(picked, true);
            });
        });
        listEl.querySelectorAll('[data-qup]').forEach(btn => {
            btn.addEventListener('click', () => {
                const idx = parseInt(btn.dataset.qup, 10);
                if (idx <= 0) return;
                const qNow = getQueue();
                [qNow[idx - 1], qNow[idx]] = [qNow[idx], qNow[idx - 1]];
                saveQueue(qNow);
            });
        });
        listEl.querySelectorAll('[data-qdel]').forEach(btn => {
            btn.addEventListener('click', () => {
                const idx = parseInt(btn.dataset.qdel, 10);
                const qNow = getQueue();
                qNow.splice(idx, 1);
                saveQueue(qNow);
            });
        });
    }

    function bindAudioToolsEvents() {
        const modal = document.getElementById('audioToolsModal');
        document.getElementById('btnPlayerAudioTools')?.addEventListener('click', () => {
            renderQueueList();
            if (modal) modal.style.display = 'flex';
        });
        document.getElementById('btnCloseAudioTools')?.addEventListener('click', () => {
            if (modal) modal.style.display = 'none';
        });
        modal?.addEventListener('click', (e) => { if (e.target === modal) modal.style.display = 'none'; });

        document.querySelectorAll('.ambient-chip-btn').forEach(btn => {
            btn.addEventListener('click', () => startAmbientSound(btn.dataset.ambient));
        });
        document.querySelectorAll('.ambient-preset-btn').forEach(btn => {
            btn.addEventListener('click', () => applyAmbientPreset(btn.dataset.ambientPreset));
        });
        document.querySelectorAll('.ambient-layer-slider').forEach(slider => {
            slider.addEventListener('input', (e) => {
                const type = slider.dataset.ambientVol;
                const level = parseFloat(e.target.value) || 0.1;
                const entry = activeAmbientLayers.get(type);
                if (entry) {
                    entry.level = level;
                    if (entry.gainNode) entry.gainNode.gain.value = level;
                }
            });
        });
        document.getElementById('btnStopAmbient')?.addEventListener('click', () => stopAmbientSound());
        document.getElementById('ambientVolumeSlider')?.addEventListener('input', (e) => {
            ambientVolume = parseFloat(e.target.value) || 0;
            if (ambientMasterGain) ambientMasterGain.gain.value = ambientVolume;
        });

        document.getElementById('btnToggleVoiceBoost')?.addEventListener('click', toggleVoiceBoost);

        const smartBtn = document.getElementById('btnToggleSmartResume');
        const syncSmartBtn = () => {
            const isOn = localStorage.getItem(STORAGE_SMART_RESUME) !== 'off';
            if (smartBtn) {
                smartBtn.classList.toggle('on', isOn);
                smartBtn.textContent = isOn ? 'Đang bật' : 'Đang tắt';
            }
        };
        syncSmartBtn();
        smartBtn?.addEventListener('click', () => {
            const isOn = localStorage.getItem(STORAGE_SMART_RESUME) !== 'off';
            localStorage.setItem(STORAGE_SMART_RESUME, isOn ? 'off' : 'on');
            syncSmartBtn();
            toast(!isOn ? '⏪ Đã bật Smart Resume (-7s)' : 'Đã tắt Smart Resume');
        });

        document.getElementById('btnClearQueue')?.addEventListener('click', () => saveQueue([]));

        window.addEventListener('plainreader:sleeptimer-ended', () => stopAmbientSound(true));
        window.addEventListener('plainreader:ended', () => {
            const q = getQueue();
            if (q.length > 0) {
                const next = q.shift();
                saveQueue(q);
                toast(`⏭️ Tự động chuyển sang sách tiếp theo: ${next.title}`);
                setTimeout(() => bridge()?.openPlayerForHistoryItem?.(next, true), 600);
            }
        });
    }

    // =========================================================================
    // 6. Custom Audio Importer (YouTube URL, Direct MP3/Podcast RSS, Local Files)
    // =========================================================================
    function extractYoutubeId(url) {
        if (!url) return '';
        const trimmed = url.trim();
        if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
        const m = trimmed.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
        return m ? m[1] : '';
    }

    function registerBookInHistory(entry) {
        const progressMap = loadJSON(STORAGE_AUDIO_PROGRESS, {});
        const existing = progressMap[entry.identifier] || {};
        progressMap[entry.identifier] = {
            ...existing,
            ...entry,
            isBookmarked: true,
            updatedAt: Date.now()
        };
        saveJSON(STORAGE_AUDIO_PROGRESS, progressMap, false);

        const bookmarks = loadJSON(STORAGE_AUDIO_BOOKMARKS, []);
        if (!bookmarks.some(b => b && (b === entry.identifier || b.identifier === entry.identifier))) {
            bookmarks.push({
                identifier: entry.identifier,
                title: entry.title,
                author: entry.author || '',
                cover: entry.cover || '',
                type: entry.type || 'custom',
                videoId: entry.videoId || '',
                addedAt: Date.now()
            });
            saveJSON(STORAGE_AUDIO_BOOKMARKS, bookmarks, true);
        } else if (window.PlainSync && typeof window.PlainSync.triggerAutoSync === 'function') {
            window.PlainSync.triggerAutoSync();
        }
        bridge()?.updateCounts?.();
        bridge()?.renderAudioHistoryTab?.();
    }

    async function handleImportYoutube() {
        const urlEl = document.getElementById('importYtUrl');
        const titleEl = document.getElementById('importYtTitle');
        const videoId = extractYoutubeId(urlEl?.value);
        if (!videoId) {
            toast('⚠️ Không nhận diện được link/ID YouTube hợp lệ');
            return;
        }
        let title = (titleEl?.value || '').trim();
        let author = 'YouTube';
        const cover = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

        if (!title) {
            try {
                const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + videoId)}&format=json`);
                if (res.ok) {
                    const meta = await res.json();
                    title = meta.title || '';
                    author = meta.author_name || 'YouTube';
                }
            } catch (e) {}
        }
        if (!title) title = `YouTube Audiobook (${videoId})`;

        const identifier = `yt_${videoId}`;
        const item = { identifier, videoId, title, author, cover, duration: 0, type: 'youtube' };
        registerBookInHistory({
            identifier,
            type: 'youtube',
            videoId,
            title,
            author,
            cover,
            trackIndex: 0,
            trackTitle: title,
            currentTime: 0,
            duration: 0,
            percent: 0
        });
        document.getElementById('importAudioModal').style.display = 'none';
        if (urlEl) urlEl.value = '';
        if (titleEl) titleEl.value = '';
        bridge()?.loadAndPlayYoutube?.(item, 0, true);
    }

    async function fetchTextWithCorsFallback(url) {
        try {
            const r = await fetch(url);
            if (r.ok) return await r.text();
        } catch (e) {}
        const proxy = await fetch(`https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`);
        if (!proxy.ok) throw new Error('Không đọc được RSS Feed');
        return await proxy.text();
    }

    async function handleImportRssOrMp3() {
        const urlEl = document.getElementById('importRssUrl');
        const titleEl = document.getElementById('importRssTitle');
        const rawUrl = (urlEl?.value || '').trim();
        if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
            toast('⚠️ Vui lòng dán URL http/https hợp lệ');
            return;
        }

        const isDirectAudio = /\.(mp3|m4a|m4b|ogg|wav|aac)(\?.*)?$/i.test(rawUrl);
        let customItem;

        if (isDirectAudio) {
            const title = (titleEl?.value || '').trim() || decodeURIComponent(rawUrl.split('/').pop().split('?')[0] || 'Audio cá nhân');
            customItem = {
                identifier: 'custom_' + Date.now(),
                type: 'custom',
                title,
                author: 'Link MP3 cá nhân',
                cover: 'icon-192.png',
                tracks: [{ index: 0, title, url: rawUrl, duration: 0 }]
            };
        } else {
            toast('⏳ Đang phân tích Podcast RSS...');
            try {
                const xmlText = await fetchTextWithCorsFallback(rawUrl);
                const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
                const chTitle = (titleEl?.value || '').trim() || doc.querySelector('channel > title')?.textContent?.trim() || 'Podcast RSS';
                const chAuthor = doc.querySelector('channel > author, channel > itunes\\:author')?.textContent?.trim() || 'Podcast RSS';
                const chImg = doc.querySelector('channel > image > url')?.textContent?.trim()
                    || doc.querySelector('channel > itunes\\:image')?.getAttribute('href')
                    || 'icon-192.png';

                const items = Array.from(doc.querySelectorAll('item')).slice(0, 60);
                const tracks = [];
                items.forEach((it, i) => {
                    const enc = it.querySelector('enclosure[url]');
                    if (!enc) return;
                    tracks.push({
                        index: i,
                        title: it.querySelector('title')?.textContent?.trim() || `Tập ${i + 1}`,
                        url: enc.getAttribute('url'),
                        duration: 0
                    });
                });
                if (tracks.length === 0) {
                    toast('⚠️ Không tìm thấy file audio nào trong RSS Feed này');
                    return;
                }
                customItem = {
                    identifier: 'rss_' + Math.abs(rawUrl.split('').reduce((a, b) => ((a << 5) - a + b.charCodeAt(0)) | 0, 0)),
                    type: 'custom',
                    title: chTitle,
                    author: chAuthor,
                    cover: chImg,
                    tracks
                };
            } catch (err) {
                toast('⚠️ Lỗi đọc RSS Feed: ' + err.message);
                return;
            }
        }

        const customMap = loadJSON(STORAGE_CUSTOM_AUDIO, {});
        customMap[customItem.identifier] = customItem;
        saveJSON(STORAGE_CUSTOM_AUDIO, customMap, false);

        registerBookInHistory({
            identifier: customItem.identifier,
            type: 'custom',
            title: customItem.title,
            author: customItem.author,
            cover: customItem.cover,
            trackIndex: 0,
            trackTitle: customItem.tracks[0].title,
            currentTime: 0,
            duration: 0,
            percent: 0
        });

        document.getElementById('importAudioModal').style.display = 'none';
        if (urlEl) urlEl.value = '';
        if (titleEl) titleEl.value = '';
        bridge()?.loadAndPlayCustomAudio?.(customItem, 0, true, 0);
    }

    function handleImportLocalFiles() {
        const input = document.getElementById('importLocalFiles');
        const titleEl = document.getElementById('importLocalTitle');
        const files = input && input.files ? Array.from(input.files) : [];
        if (files.length === 0) {
            toast('⚠️ Vui lòng chọn ít nhất 1 file audio trên máy');
            return;
        }
        files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        const tracks = files.map((f, i) => ({
            index: i,
            title: f.name.replace(/\.[^.]+$/, ''),
            url: URL.createObjectURL(f),
            duration: 0
        }));
        const bookTitle = (titleEl?.value || '').trim() || tracks[0].title || 'Audio trên máy';
        const item = {
            identifier: 'local_' + Date.now(),
            type: 'custom',
            title: bookTitle,
            author: 'File trên thiết bị (Offline)',
            cover: 'icon-192.png',
            tracks
        };
        document.getElementById('importAudioModal').style.display = 'none';
        bridge()?.loadAndPlayCustomAudio?.(item, 0, true, 0);
    }

    function bindImportAudioEvents() {
        const modal = document.getElementById('importAudioModal');
        document.getElementById('btnOpenImportAudio')?.addEventListener('click', () => {
            if (modal) modal.style.display = 'flex';
        });
        document.getElementById('btnCloseImportAudio')?.addEventListener('click', () => {
            if (modal) modal.style.display = 'none';
        });
        modal?.addEventListener('click', (e) => { if (e.target === modal) modal.style.display = 'none'; });

        document.querySelectorAll('.import-tab-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.import-tab-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                const target = btn.dataset.importTab;
                document.getElementById('importPaneYoutube').style.display = target === 'youtube' ? 'flex' : 'none';
                document.getElementById('importPaneRss').style.display = target === 'rss' ? 'flex' : 'none';
                document.getElementById('importPaneLocal').style.display = target === 'local' ? 'flex' : 'none';
            });
        });

        document.getElementById('btnSubmitImportYt')?.addEventListener('click', handleImportYoutube);
        document.getElementById('btnSubmitImportRss')?.addEventListener('click', handleImportRssOrMp3);
        document.getElementById('btnSubmitImportLocal')?.addEventListener('click', handleImportLocalFiles);
    }

    // =========================================================================
    // 7. Second Brain: Collect All Notes, Voice-to-Text, Flashback, Notes Hub, Quote PNG, AI Companion
    // =========================================================================
    function collectAllNotes() {
        const entries = [];
        const progressMap = loadJSON(STORAGE_AUDIO_PROGRESS, {});
        const notesMap = loadJSON(STORAGE_AUDIO_NOTES, {});
        const bookmarks = loadJSON(STORAGE_AUDIO_BOOKMARKS, []);
        const readerMap = loadJSON(STORAGE_READER_PROGRESS, {});

        // 1. Audio book notes (deduped across progressMap & notesMap)
        const seenIds = new Set();
        Object.entries(notesMap).forEach(([id, nObj]) => {
            if (!nObj || !nObj.text || !nObj.text.trim()) return;
            seenIds.add(id);
            const prog = progressMap[id] || {};
            entries.push({
                id: 'note_' + id,
                bookId: id,
                kind: 'note',
                kindLabel: 'Ghi chú sách nói',
                bookTitle: prog.title || nObj.title || id,
                author: prog.author || nObj.author || '',
                text: nObj.text.trim(),
                updatedAt: nObj.updatedAt || prog.noteUpdatedAt || prog.updatedAt || 0,
                sourceItem: prog.title ? { ...prog, identifier: id } : null
            });
        });
        Object.entries(progressMap).forEach(([id, prog]) => {
            if (!prog || !prog.note || !prog.note.trim() || seenIds.has(id)) return;
            entries.push({
                id: 'note_' + id,
                bookId: id,
                kind: 'note',
                kindLabel: 'Ghi chú sách nói',
                bookTitle: prog.title || id,
                author: prog.author || '',
                text: prog.note.trim(),
                updatedAt: prog.noteUpdatedAt || prog.updatedAt || 0,
                sourceItem: { ...prog, identifier: id }
            });
        });

        // 2. Timestamped audio bookmarks (supports flat real schema + nested timestamps)
        if (Array.isArray(bookmarks)) {
            bookmarks.forEach((bm, idx) => {
                if (!bm || typeof bm !== 'object') return;
                if (typeof bm.time === 'number' && bm.identifier) {
                    const prog = progressMap[bm.identifier] || {};
                    const tStr = bm.timeFormatted || fmtTime(bm.time);
                    const text = (bm.label || bm.trackTitle || `Đánh dấu tại ${tStr}`).trim();
                    entries.push({
                        id: bm.id || `ts_${bm.identifier}_${idx}`,
                        bookId: bm.identifier,
                        kind: 'timestamp',
                        kindLabel: `Mốc ${tStr}`,
                        bookTitle: bm.bookTitle || bm.title || prog.title || bm.identifier,
                        author: bm.author || prog.author || '',
                        text,
                        updatedAt: bm.createdAt || bm.bookmarkedAt || idx,
                        sourceItem: {
                            ...prog,
                            identifier: bm.identifier,
                            type: bm.type || prog.type || (bm.videoId ? 'youtube' : 'archive'),
                            videoId: bm.videoId || prog.videoId || '',
                            title: bm.bookTitle || bm.title || prog.title || bm.identifier,
                            cover: bm.cover || prog.cover || '',
                            trackIndex: typeof bm.trackIndex === 'number' ? bm.trackIndex : (prog.trackIndex || 0),
                            currentTime: bm.time
                        }
                    });
                }
                if (Array.isArray(bm.timestamps)) {
                    bm.timestamps.forEach((ts, tIdx) => {
                        if (!ts || !ts.label) return;
                        entries.push({
                            id: `ts_${bm.identifier}_${tIdx}`,
                            bookId: bm.identifier,
                            kind: 'timestamp',
                            kindLabel: `Mốc ${fmtTime(ts.time || 0)}`,
                            bookTitle: bm.title || bm.identifier,
                            author: bm.author || '',
                            text: ts.label,
                            updatedAt: ts.createdAt || bm.addedAt || idx,
                            sourceItem: progressMap[bm.identifier] || bm
                        });
                    });
                }
            });
        }

        // 3. EPUB/PDF Highlights from reader.html
        Object.entries(readerMap).forEach(([id, doc]) => {
            if (!doc || !Array.isArray(doc.highlights)) return;
            doc.highlights.forEach((hl, hIdx) => {
                if (!hl || !hl.text) return;
                entries.push({
                    id: `hl_${id}_${hIdx}`,
                    bookId: id,
                    kind: 'highlight',
                    kindLabel: 'Highlight EPUB/PDF',
                    bookTitle: doc.title || id,
                    author: hl.chapterTitle || 'Trình đọc sách',
                    text: hl.text,
                    updatedAt: hl.createdAt || doc.updatedAt || 0,
                    isReader: true
                });
            });
        });

        entries.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        return entries;
    }

    function updateNotesHubBadge() {
        const countEl = document.getElementById('notesHubCount');
        if (!countEl) return;
        const count = collectAllNotes().length;
        countEl.textContent = count;
        countEl.style.display = count > 0 ? 'inline-flex' : 'none';
    }

    function getSrsNoteKey(entry) {
        const raw = `${entry.kind || ''}|${entry.bookTitle || ''}|${(entry.text || '').slice(0, 80)}`;
        let h = 0;
        for (let i = 0; i < raw.length; i++) h = ((h << 5) - h + raw.charCodeAt(i)) | 0;
        return 'srs_' + Math.abs(h).toString(36);
    }

    function getDueSrsQueue(allNotes) {
        const srsMap = loadJSON(STORAGE_SRS_STATE, {});
        const now = Date.now();
        const due = [];
        allNotes.forEach((n) => {
            const key = getSrsNoteKey(n);
            const rec = srsMap[key];
            if (!rec || !rec.dueAt || rec.dueAt <= now) {
                due.push({ entry: n, key, rec: rec || { intervalDays: 0, reps: 0 } });
            }
        });
        return { due, srsMap };
    }

    function reviewSrsCard(key, quality) {
        const srsMap = loadJSON(STORAGE_SRS_STATE, {});
        const cur = srsMap[key] || { intervalDays: 0, reps: 0 };
        let nextDays = 1;
        let nextReps = (cur.reps || 0) + 1;
        if (quality === 'again') {
            nextDays = 1;
            nextReps = 0;
        } else if (quality === 'good') {
            nextDays = cur.intervalDays >= 3 ? Math.round(cur.intervalDays * 2) : 3;
        } else if (quality === 'easy') {
            nextDays = cur.intervalDays >= 7 ? Math.round(cur.intervalDays * 2.5) : 14;
        }
        srsMap[key] = {
            intervalDays: nextDays,
            reps: nextReps,
            dueAt: Date.now() + nextDays * 86400000,
            lastReviewedAt: Date.now()
        };
        saveJSON(STORAGE_SRS_STATE, srsMap, true);
        return nextDays;
    }

    function renderDailyFlashback() {
        const mount = document.getElementById('dailyFlashbackMount');
        if (!mount) return;
        const all = collectAllNotes();

        const stats = loadStats();
        const finished = loadJSON(STORAGE_FINISHED, []);
        const progressMap = loadJSON(STORAGE_AUDIO_PROGRESS, {});
        const completedAudio = Object.values(progressMap).filter((p) => p && p.percent >= 90).length;
        const completedEbooks = cachedCloudR2Books.filter((b) => b && b.status === 'finished').length;
        const completedBooks = finished.length + completedAudio + completedEbooks;
        const goal = Math.max(1, stats.annualGoal || 12);
        const goalPct = Math.min(100, Math.round((completedBooks / goal) * 100));
        const streaks = computeStreaks(stats.dailySeconds || {});

        const dayOfYear = Math.max(1, Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 1).getTime()) / 86400000));
        const expectedByNow = (goal * dayOfYear) / 365;
        const paceDiff = Math.round(completedBooks - expectedByNow);
        const paceText = paceDiff >= 0
            ? `🚀 Nhanh hơn tiến độ ${paceDiff} cuốn`
            : `⏳ Cần thêm ${Math.abs(paceDiff)} cuốn để kịp mục tiêu`;

        const { due } = getDueSrsQueue(all);
        const currentCard = due.length > 0 ? due[(flashbackOffset) % due.length] : (all.length ? { entry: all[0], key: getSrsNoteKey(all[0]), rec: {} } : null);

        mount.innerHTML = `
            <div class="bento-home-grid">
                <div class="bento-goal-card">
                    <div class="bento-goal-top">
                        <span class="bento-goal-title">🎯 Mục tiêu ${new Date().getFullYear()} • 🔥 Streak ${streaks.current} ngày</span>
                        <button type="button" class="flashback-btn" id="btnQuickGoalEdit" title="Đổi mục tiêu năm">Sửa</button>
                    </div>
                    <div class="bento-goal-num">${completedBooks} / ${goal} <span style="font-size:0.82rem;font-weight:500;color:var(--text-secondary);">cuốn (${goalPct}%)</span></div>
                    <div class="bento-goal-bar"><div class="bento-goal-fill" style="width:${goalPct}%"></div></div>
                    <div class="bento-goal-meta">
                        <span>${paceText}</span>
                        <span>⏱ Tổng: ${Math.round((stats.totalSeconds || 0) / 3600 * 10) / 10}h</span>
                    </div>
                </div>
                <div class="bento-srs-card">
                    ${currentCard ? `
                        <div class="bento-goal-top">
                            <span class="flashback-badge">🧠 Ôn tập hôm nay • ${due.length} thẻ đến hạn</span>
                            <button type="button" class="flashback-btn" id="btnFlashbackOpen">Kho &amp; Markdown ↗</button>
                        </div>
                        <p class="flashback-quote">"${esc(currentCard.entry.text.slice(0, 210))}${currentCard.entry.text.length > 210 ? '…' : ''}"</p>
                        <div class="flashback-source">— <strong>${esc(currentCard.entry.bookTitle)}</strong></div>
                        <div class="srs-rating-row">
                            <button type="button" class="srs-btn" data-srs-rate="again">🔄 Ôn sớm (1d)</button>
                            <button type="button" class="srs-btn good" data-srs-rate="good">👍 Đã nhớ (+${currentCard.rec?.intervalDays >= 3 ? currentCard.rec.intervalDays * 2 : 3}d)</button>
                            <button type="button" class="srs-btn easy" data-srs-rate="easy">⚡ Rất nhớ (+${currentCard.rec?.intervalDays >= 7 ? Math.round(currentCard.rec.intervalDays * 2.5) : 14}d)</button>
                            <button type="button" class="flashback-btn" id="btnFlashbackNext">🎲 Đổi thẻ</button>
                        </div>
                    ` : `
                        <div class="bento-goal-top">
                            <span class="flashback-badge">🧠 Ôn tập Highlight (Spaced Repetition)</span>
                            <button type="button" class="flashback-btn" id="btnFlashbackOpen">Mở kho ghi chú ↗</button>
                        </div>
                        <p class="flashback-quote" style="color:var(--text-secondary);">Chưa có ghi chú hoặc highlight nào. Khi đọc/nghe sách, hãy lưu trích dẫn để hệ thống nhắc ôn lại mỗi ngày giúp nhớ lâu hơn.</p>
                    `}
                </div>
            </div>
        `;

        document.getElementById('btnQuickGoalEdit')?.addEventListener('click', () => {
            const v = window.prompt('Đặt mục tiêu số cuốn hoàn thành trong năm nay:', String(goal));
            const num = parseInt(v || '', 10);
            if (num >= 1 && num <= 500) {
                const s = loadStats();
                s.annualGoal = num;
                saveJSON(STORAGE_STATS, s, true);
                renderDailyFlashback();
                toast(`🎯 Đã cập nhật mục tiêu năm: ${num} cuốn`);
            }
        });

        mount.querySelectorAll('[data-srs-rate]').forEach((btn) => {
            btn.addEventListener('click', () => {
                if (!currentCard) return;
                const days = reviewSrsCard(currentCard.key, btn.dataset.srsRate);
                toast(`✅ Sẽ nhắc lại sau ${days} ngày`);
                renderDailyFlashback();
            });
        });

        document.getElementById('btnFlashbackNext')?.addEventListener('click', () => {
            flashbackOffset++;
            renderDailyFlashback();
        });
        document.getElementById('btnFlashbackOpen')?.addEventListener('click', () => {
            bridge()?.switchTab?.('notes-hub');
        });
    }

    function openQuoteCardModal(entry) {
        const modal = document.getElementById('quoteCardModal');
        const canvas = document.getElementById('quoteCardCanvas');
        const previewImg = document.getElementById('quoteCardPreviewImg');
        if (!modal || !canvas || !previewImg) return;

        const ctx = canvas.getContext('2d');
        const W = 1080, H = 1080;

        // Dark-Navy gradient card background
        const grad = ctx.createLinearGradient(0, 0, W, H);
        grad.addColorStop(0, '#0b0e1d');
        grad.addColorStop(0.55, '#151936');
        grad.addColorStop(1, '#09222a');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);

        // Decorative border frame
        ctx.strokeStyle = 'rgba(0, 206, 201, 0.35)';
        ctx.lineWidth = 4;
        ctx.strokeRect(48, 48, W - 96, H - 96);

        // Quotation mark
        ctx.fillStyle = '#00cec9';
        ctx.font = 'bold 120px Georgia, serif';
        ctx.fillText('“', 96, 195);

        // Wrap quote text (safely break super-long tokens so PNG never overflows)
        ctx.fillStyle = '#f8fafc';
        ctx.font = '500 42px Inter, Segoe UI, sans-serif';
        const maxWidth = W - 200;
        const rawWords = entry.text.replace(/\s+/g, ' ').trim().split(' ');
        const words = [];
        rawWords.forEach((w) => {
            if (ctx.measureText(w).width <= maxWidth) {
                words.push(w);
            } else {
                let chunk = '';
                for (const ch of w) {
                    if (ctx.measureText(chunk + ch).width > maxWidth) {
                        if (chunk) words.push(chunk);
                        chunk = ch;
                    } else {
                        chunk += ch;
                    }
                }
                if (chunk) words.push(chunk);
            }
        });
        const lines = [];
        let line = '';
        for (const w of words) {
            const test = line ? `${line} ${w}` : w;
            if (ctx.measureText(test).width > maxWidth) {
                if (line) lines.push(line);
                line = w;
                if (lines.length >= 10) break;
            } else {
                line = test;
            }
        }
        if (line && lines.length < 10) lines.push(line);
        if (words.length > 0 && lines.length === 10) lines[9] += '…';

        let y = 270;
        lines.forEach((ln) => {
            ctx.fillText(ln, 100, y);
            y += 60;
        });

        // Book title & author footer
        ctx.fillStyle = '#a29bfe';
        ctx.font = 'bold 34px Inter, Segoe UI, sans-serif';
        ctx.fillText(entry.bookTitle.slice(0, 48), 100, H - 150);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '400 28px Inter, Segoe UI, sans-serif';
        ctx.fillText(entry.author ? entry.author.slice(0, 50) : 'PlainReader Notes', 100, H - 102);

        ctx.fillStyle = '#00cec9';
        ctx.font = 'bold 26px Inter, Segoe UI, sans-serif';
        ctx.fillText('PlainReader', W - 255, H - 102);

        const dataUrl = canvas.toDataURL('image/png');
        previewImg.src = dataUrl;
        modal.style.display = 'flex';

        document.getElementById('btnDownloadQuotePng').onclick = () => {
            const a = document.createElement('a');
            a.href = dataUrl;
            a.download = `quote-${Date.now()}.png`;
            a.click();
        };
    }

    function exportNotesAsMarkdown() {
        const all = collectAllNotes();
        if (all.length === 0) {
            toast('Chưa có ghi chú nào để xuất');
            return;
        }
        const byBook = {};
        all.forEach((e) => {
            const key = e.bookTitle;
            if (!byBook[key]) byBook[key] = [];
            byBook[key].push(e);
        });
        let md = `---\ntitle: PlainReader Notes Export\nexported: ${new Date().toISOString()}\ncount: ${all.length}\n---\n\n# Kho Ghi Chú PlainReader (${new Date().toLocaleDateString('vi-VN')})\n\n`;
        Object.entries(byBook).forEach(([title, items]) => {
            md += `## ${title}\n`;
            items.forEach((it) => {
                md += `- **[${it.kindLabel}]**: ${it.text.replace(/\n/g, ' ')}\n`;
            });
            md += '\n';
        });
        const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `plainreader-notes-${todayKey()}.md`;
        a.click();
        URL.revokeObjectURL(url);
        toast('⬇️ Đã xuất toàn bộ ghi chú ra file Markdown (.md)');
    }

    function renderNotesHubGridOnly() {
        const grid = document.getElementById('notesHubGrid');
        if (!grid) return;

        const all = collectAllNotes();
        const subEl = document.getElementById('notesHubSubCount');
        if (subEl) subEl.textContent = all.length;
        const allPill = document.getElementById('nhfAllPill');
        if (allPill) allPill.textContent = `Tất cả (${all.length})`;

        const q = notesHubSearch.toLowerCase().trim();
        const filtered = all.filter((e) => {
            if (notesHubFilter !== 'all' && e.kind !== notesHubFilter) return false;
            if (q && !`${e.bookTitle} ${e.author} ${e.text}`.toLowerCase().includes(q)) return false;
            return true;
        });

        grid.innerHTML = '';
        if (filtered.length === 0) {
            grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;display:flex;padding:40px 20px;"><h3>Không có ghi chú phù hợp</h3><p>Hãy bấm nút Ghi chú khi nghe sách hoặc tô sáng đoạn văn trong trang Đọc sách.</p></div>';
            return;
        }

        filtered.forEach((entry) => {
            const card = document.createElement('div');
            card.className = 'note-hub-card';
            const badgeCls = entry.kind === 'highlight' ? 'is-highlight' : (entry.kind === 'timestamp' ? 'is-timestamp' : '');
            card.innerHTML = `
                <div>
                    <div class="note-hub-card-head">
                        <span class="note-hub-type-badge ${badgeCls}">${esc(entry.kindLabel)}</span>
                        <span style="font-size:0.72rem;color:var(--text-muted);">${entry.updatedAt ? new Date(entry.updatedAt).toLocaleDateString('vi-VN') : ''}</span>
                    </div>
                    <div class="note-hub-book" style="margin-top:8px;">${esc(entry.bookTitle)}</div>
                    ${entry.author ? `<div class="note-hub-author">${esc(entry.author)}</div>` : ''}
                    <div class="note-hub-text" style="margin-top:10px;">${esc(entry.text)}</div>
                </div>
                <div class="note-hub-card-actions">
                    <button type="button" class="card-tag-btn" data-nh-quote="1">🖼️ Tạo ảnh Quote</button>
                    ${entry.sourceItem ? '<button type="button" class="card-queue-btn" data-nh-open="1">▶ Mở sách</button>' : (entry.isReader ? '<a href="reader.html" class="card-queue-btn">📖 Mở Reader</a>' : '')}
                </div>
            `;
            card.querySelector('[data-nh-quote]')?.addEventListener('click', () => openQuoteCardModal(entry));
            card.querySelector('[data-nh-open]')?.addEventListener('click', () => {
                bridge()?.openPlayerForHistoryItem?.(entry.sourceItem, false);
            });
            grid.appendChild(card);
        });
    }

    function renderNotesHub() {
        const container = document.getElementById('contentNotesHub');
        if (!container) return;
        updateNotesHubBadge();

        if (!document.getElementById('notesHubSearchInput')) {
            const all = collectAllNotes();
            container.innerHTML = `
                <div class="notes-hub-header">
                    <div class="notes-hub-top-row">
                        <div>
                            <h2>📝 Kho Ghi Chú & Second Brain</h2>
                            <div style="font-size:0.84rem;color:var(--text-secondary);">Tổng hợp mọi ghi chú sách nói, mốc thời gian & highlight EPUB/PDF (<span id="notesHubSubCount">${all.length}</span> mục)</div>
                        </div>
                        <div style="display:flex;gap:8px;flex-wrap:wrap;">
                            <button type="button" id="btnToggleNotesFlashcard" class="flashback-btn">🧠 Ôn tập Flashcard</button>
                            <button type="button" id="btnExportNotesMd" class="btn-import-audio-trigger">⬇️ Xuất Markdown (.md)</button>
                        </div>
                    </div>
                    <div id="notesFlashcardMount"></div>
                    <div class="notes-hub-controls">
                        <input type="search" id="notesHubSearchInput" class="notes-hub-search" value="${esc(notesHubSearch)}" placeholder="Tìm trong ghi chú, tên sách, trích dẫn...">
                        <div class="notes-hub-filter-pills">
                            <button type="button" id="nhfAllPill" class="history-pill-btn ${notesHubFilter === 'all' ? 'active' : ''}" data-nhf="all">Tất cả (${all.length})</button>
                            <button type="button" class="history-pill-btn ${notesHubFilter === 'note' ? 'active' : ''}" data-nhf="note">Ghi chú</button>
                            <button type="button" class="history-pill-btn ${notesHubFilter === 'timestamp' ? 'active' : ''}" data-nhf="timestamp">Mốc giờ</button>
                            <button type="button" class="history-pill-btn ${notesHubFilter === 'highlight' ? 'active' : ''}" data-nhf="highlight">Highlight</button>
                        </div>
                    </div>
                </div>
                <div class="notes-hub-grid" id="notesHubGrid"></div>
            `;

            document.getElementById('btnExportNotesMd')?.addEventListener('click', exportNotesAsMarkdown);
            document.getElementById('btnToggleNotesFlashcard')?.addEventListener('click', () => {
                notesFlashcardOpen = !notesFlashcardOpen;
                renderNotesFlashcardDeck();
            });
            document.getElementById('notesHubSearchInput')?.addEventListener('input', (e) => {
                notesHubSearch = e.target.value;
                renderNotesHubGridOnly();
            });
            container.querySelectorAll('[data-nhf]').forEach(btn => {
                btn.addEventListener('click', () => {
                    notesHubFilter = btn.dataset.nhf;
                    container.querySelectorAll('[data-nhf]').forEach(b => b.classList.toggle('active', b.dataset.nhf === notesHubFilter));
                    renderNotesHubGridOnly();
                });
            });
        }

        renderNotesFlashcardDeck();
        renderNotesHubGridOnly();
    }

    function renderNotesFlashcardDeck() {
        const mount = document.getElementById('notesFlashcardMount');
        if (!mount) return;
        if (!notesFlashcardOpen) {
            mount.innerHTML = '';
            return;
        }
        const all = collectAllNotes();
        const { due } = getDueSrsQueue(all);
        if (!all.length) {
            mount.innerHTML = '<div class="srs-deck-card">Chưa có ghi chú hay highlight nào để ôn tập.</div>';
            return;
        }
        const card = due[0] || { entry: all[Math.floor(Math.random() * all.length)], key: null, rec: {} };
        const key = card.key || getSrsNoteKey(card.entry);
        mount.innerHTML = `
            <div class="srs-deck-card">
                <div class="bento-goal-top">
                    <span class="flashback-badge">🧠 Flashcard (${due.length} thẻ đến hạn / ${all.length} tổng)</span>
                    <button type="button" class="flashback-btn" id="btnCloseNotesDeck">Đóng ✕</button>
                </div>
                <p class="flashback-quote" style="font-size:1rem;">"${esc(card.entry.text)}"</p>
                <div class="flashback-source">— <strong>${esc(card.entry.bookTitle)}</strong>${card.entry.author ? ` • ${esc(card.entry.author)}` : ''}</div>
                <div class="srs-rating-row">
                    <button type="button" class="srs-btn" data-deck-rate="again">🔄 Ôn sớm (1 ngày)</button>
                    <button type="button" class="srs-btn good" data-deck-rate="good">👍 Đã nhớ (+3–7 ngày)</button>
                    <button type="button" class="srs-btn easy" data-deck-rate="easy">⚡ Rất nhớ (+14–30 ngày)</button>
                </div>
            </div>
        `;
        document.getElementById('btnCloseNotesDeck')?.addEventListener('click', () => {
            notesFlashcardOpen = false;
            renderNotesFlashcardDeck();
        });
        mount.querySelectorAll('[data-deck-rate]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const days = reviewSrsCard(key, btn.dataset.deckRate);
                toast(`🧠 Đã hẹn ôn lại sau ${days} ngày`);
                renderNotesFlashcardDeck();
                renderDailyFlashback();
            });
        });
    }

    function bindVoiceNoteButtons() {
        const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
        const wire = (btnId, textareaId) => {
            const btn = document.getElementById(btnId);
            const ta = document.getElementById(textareaId);
            if (!btn || !ta) return;

            btn.addEventListener('click', () => {
                if (!SpeechRec) {
                    toast('⚠️ Trình duyệt hiện tại chưa hỗ trợ nhận diện giọng nói Web Speech');
                    return;
                }
                const rec = new SpeechRec();
                rec.lang = 'vi-VN';
                rec.interimResults = false;
                rec.maxAlternatives = 1;
                btn.classList.add('listening');
                btn.querySelector('span').textContent = '🔴 Đang nghe...';

                rec.onresult = (e) => {
                    const transcript = e.results?.[0]?.[0]?.transcript?.trim();
                    if (transcript) {
                        const s = bridge()?.getState?.();
                        const stamp = s && s.currentTime > 0 ? `[${fmtTime(s.currentTime)}] ` : '';
                        const prefix = ta.value && !ta.value.endsWith('\n') ? '\n' : '';
                        ta.value += `${prefix}${stamp}${transcript}`;
                        ta.dispatchEvent(new Event('input', { bubbles: true }));
                        toast('🎙️ Đã chép giọng nói vào ghi chú!');
                    }
                };
                rec.onerror = () => toast('⚠️ Không thu được giọng nói, hãy thử lại');
                rec.onend = () => {
                    btn.classList.remove('listening');
                    btn.querySelector('span').textContent = '🎙️ Nói ghi chú';
                };
                rec.start();
            });
        };
        wire('btnVoiceNotePlayer', 'playerNotesTextarea');
        wire('btnVoiceNoteModal', 'audioNoteModalTextarea');
    }

    // AI Book Companion
    async function runAiCompanion(promptText) {
        const outEl = document.getElementById('aiCompanionOutput');
        const b = bridge();
        const s = b?.getState?.();
        if (!outEl || !s || !s.title) return;

        outEl.textContent = '✨ Trợ lý AI đang suy nghĩ...';
        const apiKey = b.getGeminiKey ? b.getGeminiKey() : '';
        const pct = s.duration > 0 ? Math.round((s.currentTime / s.duration) * 100) : 0;
        const fullPrompt = `Bạn là trợ lý sách thông minh bằng tiếng Việt.\nCuốn sách: "${s.title}" của "${s.author || 'Không rõ'}".\nNgười dùng đang nghe ở phần "${s.trackTitle || 'Chương hiện tại'}" (${pct}%).\nYêu cầu: ${promptText}\nHãy trả lời súc tích, rõ ràng, gạch đầu dòng dễ đọc trên điện thoại.`;

        if (apiKey) {
            const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
            for (const model of models) {
                try {
                    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ contents: [{ parts: [{ text: fullPrompt }] }] })
                    });
                    if (res.ok) {
                        const json = await res.json();
                        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
                        if (text) {
                            outEl.textContent = text;
                            return;
                        }
                    }
                } catch (e) {}
            }
        }

        outEl.textContent = `📚 Gợi ý nhanh cho "${s.title}" (${pct}%):\n• Hiện chưa kết nối được Gemini trực tuyến (hết quota hoặc offline).\n• Gợi ý tiếp tục: Bạn đang dừng ở "${s.trackTitle || s.title}" lúc ${fmtTime(s.currentTime)}. Hãy thử dùng nút "Smart Resume (-7s)" hoặc xem lại Ghi chú cá nhân để nắm nhanh bối cảnh trước khi nghe tiếp.`;
    }

    function bindAiCompanionEvents() {
        const modal = document.getElementById('aiCompanionModal');
        document.getElementById('btnPlayerAiCompanion')?.addEventListener('click', () => {
            const s = bridge()?.getState?.();
            const metaEl = document.getElementById('aiCompanionBookMeta');
            if (metaEl && s) {
                const pct = s.duration > 0 ? Math.round((s.currentTime / s.duration) * 100) : 0;
                metaEl.textContent = `📖 ${s.title || 'Chưa chọn sách'} (${pct}% • ${fmtTime(s.currentTime)})`;
            }
            if (modal) modal.style.display = 'flex';
        });
        document.getElementById('btnCloseAiCompanion')?.addEventListener('click', () => { if (modal) modal.style.display = 'none'; });
        modal?.addEventListener('click', (e) => { if (e.target === modal) modal.style.display = 'none'; });

        document.getElementById('btnAiRecap')?.addEventListener('click', () => {
            runAiCompanion('Hãy nhắc lại bối cảnh, nhân vật và mạch nội dung trước mốc hiện tại để người nghe nhớ lại, TUYỆT ĐỐI KHÔNG spoil diễn biến phía sau.');
        });
        document.getElementById('btnAiKeyTakeaways')?.addEventListener('click', () => {
            runAiCompanion('Tóm tắt 5 ý chính / bài học đắt giá nhất từ cuốn sách này.');
        });
        const aiInput = document.getElementById('aiCompanionInput');
        document.getElementById('btnAiCompanionAsk')?.addEventListener('click', () => {
            if (aiInput && aiInput.value.trim()) runAiCompanion(aiInput.value.trim());
        });
        aiInput?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && aiInput.value.trim()) {
                e.preventDefault();
                runAiCompanion(aiInput.value.trim());
            }
        });

        // Quote Card modal close
        const qModal = document.getElementById('quoteCardModal');
        document.getElementById('btnCloseQuoteCard')?.addEventListener('click', () => { if (qModal) qModal.style.display = 'none'; });
        qModal?.addEventListener('click', (e) => { if (e.target === qModal) qModal.style.display = 'none'; });

        // Close enhancement modals / overlay cleanly with Escape
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            const driving = document.getElementById('drivingModeOverlay');
            if (driving && driving.style.display !== 'none') {
                driving.style.display = 'none';
                releaseScreenWakeLock();
                return;
            }
            ['quoteCardModal', 'aiCompanionModal', 'audioToolsModal', 'importAudioModal'].forEach((id) => {
                const m = document.getElementById(id);
                if (m && m.style.display !== 'none') m.style.display = 'none';
            });
        });
    }

    // =========================================================================
    // 8. Bento Stats Dashboard, Streak, Annual Goal, Ratings & Custom Tags
    // =========================================================================
    function getStats() {
        const s = loadJSON(STORAGE_STATS, {});
        return {
            totalSeconds: s.totalSeconds || 0,
            dailySeconds: s.dailySeconds && typeof s.dailySeconds === 'object' ? s.dailySeconds : {},
            annualGoal: s.annualGoal || 24
        };
    }

    function flushListeningSeconds() {
        if (listeningSecondsBuffer <= 0) return;
        const stats = getStats();
        const k = todayKey();
        stats.totalSeconds = (stats.totalSeconds || 0) + listeningSecondsBuffer;
        stats.dailySeconds[k] = (stats.dailySeconds[k] || 0) + listeningSecondsBuffer;
        listeningSecondsBuffer = 0;
        saveJSON(STORAGE_STATS, stats, true);
    }

    function computeStreaks(dailySeconds) {
        const activeDays = new Set(
            Object.entries(dailySeconds)
                .filter(([, secs]) => secs >= 60)
                .map(([d]) => d)
        );
        let current = 0;
        const cursor = new Date();
        if (!activeDays.has(todayKey(cursor))) {
            cursor.setDate(cursor.getDate() - 1);
        }
        while (activeDays.has(todayKey(cursor))) {
            current++;
            cursor.setDate(cursor.getDate() - 1);
        }

        const sorted = Array.from(activeDays).sort();
        let best = 0, run = 0, prevMs = null;
        sorted.forEach((d) => {
            const ms = new Date(d + 'T00:00:00').getTime();
            if (prevMs !== null && Math.round((ms - prevMs) / 86400000) === 1) run++;
            else run = 1;
            if (run > best) best = run;
            prevMs = ms;
        });
        return { current, best };
    }

    function renderStatsDashboard() {
        const container = document.getElementById('contentStats');
        if (!container) return;

        const stats = getStats();
        const streaks = computeStreaks(stats.dailySeconds);
        const totalHours = (stats.totalSeconds / 3600).toFixed(1);
        const todayMins = Math.round((stats.dailySeconds[todayKey()] || 0) / 60);

        const finished = loadJSON(STORAGE_FINISHED, []);
        const progressMap = loadJSON(STORAGE_AUDIO_PROGRESS, {});
        const completedAudio = Object.values(progressMap).filter(p => p && p.percent >= 90).length;
        const completedBooks = finished.length + completedAudio;
        const goalPct = Math.min(100, Math.round((completedBooks / Math.max(1, stats.annualGoal)) * 100));

        // 14-day chart
        const bars = [];
        let maxDaySecs = 60;
        for (let i = 13; i >= 0; i--) {
            const d = new Date();
            d.setDate(d.getDate() - i);
            const k = todayKey(d);
            const secs = stats.dailySeconds[k] || 0;
            if (secs > maxDaySecs) maxDaySecs = secs;
            bars.push({ label: `${d.getDate()}/${d.getMonth() + 1}`, secs });
        }

        const metaMap = loadJSON(STORAGE_BOOK_META, {});
        const ratedList = Object.entries(metaMap)
            .filter(([, m]) => m && m.rating > 0)
            .sort((a, b) => (b[1].rating || 0) - (a[1].rating || 0))
            .slice(0, 5);

        container.innerHTML = `
            <div class="stats-bento-grid">
                <div class="bento-tile span-2 hero-gradient">
                    <div class="bento-label">⏱️ Tổng Thời Gian Nghe</div>
                    <div class="bento-big-value">${totalHours} giờ</div>
                    <div class="bento-sub">Hôm nay đã nghe: <strong>${todayMins} phút</strong> • Tự động lưu mỗi 15 giây</div>
                </div>

                <div class="bento-tile">
                    <div class="bento-label">🔥 Chuỗi Ngày (Streak)</div>
                    <div class="bento-big-value">${streaks.current} ngày</div>
                    <div class="bento-sub">Kỷ lục tốt nhất: <strong>${streaks.best} ngày</strong></div>
                </div>

                <div class="bento-tile">
                    <div class="bento-label">🎯 Mục Tiêu Năm</div>
                    <div class="bento-big-value">${completedBooks} / ${stats.annualGoal}</div>
                    <div class="reader-progress-bar"><div class="reader-progress-bar-fill" style="width:${goalPct}%"></div></div>
                    <div class="stats-goal-row">
                        <span style="font-size:0.76rem;color:var(--text-secondary);">Đặt mục tiêu:</span>
                        <input type="number" min="1" max="500" id="statsGoalInput" class="stats-goal-input" value="${stats.annualGoal}">
                    </div>
                </div>

                <div class="bento-tile span-4">
                    <div class="enhance-row-between">
                        <div class="bento-label">📊 Hoạt Động Nghe 14 Ngày Gần Nhất</div>
                        <span class="bento-sub">Cột cao nhất: ${Math.round(maxDaySecs / 60)} phút</span>
                    </div>
                    <div class="stats-chart-bars">
                        ${bars.map(b => {
                            const h = Math.max(4, Math.round((b.secs / maxDaySecs) * 100));
                            return `<div class="stats-bar-col" title="${b.label}: ${Math.round(b.secs / 60)} phút">
                                <div class="stats-bar-fill" style="height:${h}%"></div>
                                <span class="stats-bar-label">${b.label}</span>
                            </div>`;
                        }).join('')}
                    </div>
                </div>

                <div class="bento-tile span-2">
                    <div class="bento-label">⭐ Đánh Giá Cá Nhân Gần Đây</div>
                    ${ratedList.length === 0
                        ? '<div class="bento-sub">Chấm sao (1–5 ★) trực tiếp trên thẻ sách ngoài trang Đang nghe để xếp hạng sách yêu thích.</div>'
                        : ratedList.map(([id, m]) => {
                            const title = (progressMap[id] && progressMap[id].title) || id;
                            return `<div style="display:flex;justify-content:space-between;gap:8px;font-size:0.84rem;">
                                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(title)}</span>
                                <span style="color:#fdcb6e;flex-shrink:0;">${'★'.repeat(m.rating)}</span>
                            </div>`;
                        }).join('')}
                </div>

                <div class="bento-tile span-2">
                    <div class="bento-label">📝 Kho Kiến Thức</div>
                    <div class="bento-big-value">${collectAllNotes().length} ghi chú</div>
                    <div class="bento-sub">Đồng bộ tự động qua GitHub giữa iPhone & máy tính</div>
                </div>
            </div>
        `;

        document.getElementById('statsGoalInput')?.addEventListener('change', (e) => {
            const val = Math.max(1, Math.min(500, parseInt(e.target.value, 10) || 24));
            const s = getStats();
            s.annualGoal = val;
            saveJSON(STORAGE_STATS, s, true);
            renderStatsDashboard();
            toast(`🎯 Đã cập nhật mục tiêu năm: ${val} cuốn`);
        });
    }

    // Custom Tags & Star Ratings on History Cards
    function getBookMeta() {
        return loadJSON(STORAGE_BOOK_META, {});
    }

    function renderTagFilterRow() {
        const row = document.getElementById('historyTagFilterRow');
        if (!row) return;
        const metaMap = getBookMeta();
        const tagCounts = {};
        Object.values(metaMap).forEach((m) => {
            if (m && Array.isArray(m.tags)) {
                m.tags.forEach(t => { tagCounts[t] = (tagCounts[t] || 0) + 1; });
            }
        });
        const tags = Object.keys(tagCounts);
        if (tags.length === 0) {
            row.innerHTML = '';
            activeTagFilter = 'all';
            return;
        }
        row.innerHTML = `
            <button type="button" class="history-tag-filter-chip ${activeTagFilter === 'all' ? 'active' : ''}" data-htag="all">🏷️ Mọi nhãn</button>
            ${tags.map(t => `<button type="button" class="history-tag-filter-chip ${activeTagFilter === t ? 'active' : ''}" data-htag="${esc(t)}">${esc(t)} (${tagCounts[t]})</button>`).join('')}
        `;
        row.querySelectorAll('[data-htag]').forEach(btn => {
            btn.addEventListener('click', () => {
                activeTagFilter = btn.dataset.htag;
                renderTagFilterRow();
                applyTagFilterToGrid();
            });
        });
    }

    function applyTagFilterToGrid() {
        const grid = document.getElementById('historyGrid');
        if (!grid) return;
        const metaMap = getBookMeta();
        grid.querySelectorAll('.history-card[data-id]').forEach(card => {
            if (activeTagFilter === 'all') {
                card.style.display = '';
                return;
            }
            const id = card.getAttribute('data-id');
            const tags = (metaMap[id] && Array.isArray(metaMap[id].tags)) ? metaMap[id].tags : [];
            card.style.display = tags.includes(activeTagFilter) ? '' : 'none';
        });
    }

    function enhanceHistoryCards() {
        const grid = document.getElementById('historyGrid');
        if (!grid) return;
        const progressMap = loadJSON(STORAGE_AUDIO_PROGRESS, {});
        const metaMap = getBookMeta();
        const queueIds = new Set(getQueue().map(q => q.identifier));

        grid.querySelectorAll('.history-card[data-id]').forEach(card => {
            const id = card.getAttribute('data-id');
            if (!id || card.querySelector('.history-card-enhance-bar')) return;
            const meta = metaMap[id] || { rating: 0, tags: [] };
            const tags = Array.isArray(meta.tags) ? meta.tags : [];
            const rating = meta.rating || 0;

            const bar = document.createElement('div');
            bar.className = 'history-card-enhance-bar';
            bar.innerHTML = `
                <div class="card-stars-wrap" title="Chấm sao yêu thích">
                    ${[1, 2, 3, 4, 5].map(n => `<button type="button" class="card-star-btn ${n <= rating ? 'filled' : ''}" data-star="${n}">★</button>`).join('')}
                </div>
                <div class="card-tags-wrap">
                    ${tags.map(t => `<span class="card-custom-tag">${esc(t)} <span data-rmtag="${esc(t)}" style="cursor:pointer;opacity:0.75;">×</span></span>`).join('')}
                    <button type="button" class="card-tag-btn" data-addtag="1">+ Nhãn</button>
                    <button type="button" class="card-queue-btn ${queueIds.has(id) ? 'in-queue' : ''}" data-addqueue="1">${queueIds.has(id) ? '✓ Hàng đợi' : '+ Hàng đợi'}</button>
                </div>
            `;

            bar.querySelectorAll('[data-star]').forEach(starBtn => {
                starBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const n = parseInt(starBtn.dataset.star, 10);
                    const allMeta = getBookMeta();
                    const cur = allMeta[id] || { rating: 0, tags: [] };
                    cur.rating = cur.rating === n ? 0 : n;
                    allMeta[id] = cur;
                    saveJSON(STORAGE_BOOK_META, allMeta, true);
                    bar.querySelectorAll('[data-star]').forEach(b => b.classList.toggle('filled', parseInt(b.dataset.star, 10) <= cur.rating));
                });
            });

            bar.querySelector('[data-addtag]')?.addEventListener('click', (e) => {
                e.stopPropagation();
                const label = window.prompt('Nhập tên kệ / nhãn (VD: Nghe trước khi ngủ, Tâm lý, Hay nhất):');
                if (!label || !label.trim()) return;
                const clean = label.trim().slice(0, 28);
                const allMeta = getBookMeta();
                const cur = allMeta[id] || { rating: 0, tags: [] };
                if (!Array.isArray(cur.tags)) cur.tags = [];
                if (!cur.tags.includes(clean)) cur.tags.push(clean);
                allMeta[id] = cur;
                saveJSON(STORAGE_BOOK_META, allMeta, true);
                bar.remove();
                enhanceHistoryCards();
                renderTagFilterRow();
            });

            bar.querySelectorAll('[data-rmtag]').forEach(rm => {
                rm.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const t = rm.dataset.rmtag;
                    const allMeta = getBookMeta();
                    if (allMeta[id] && Array.isArray(allMeta[id].tags)) {
                        allMeta[id].tags = allMeta[id].tags.filter(x => x !== t);
                        saveJSON(STORAGE_BOOK_META, allMeta, true);
                        bar.remove();
                        enhanceHistoryCards();
                        renderTagFilterRow();
                        applyTagFilterToGrid();
                    }
                });
            });

            bar.querySelector('[data-addqueue]')?.addEventListener('click', (e) => {
                e.stopPropagation();
                const item = progressMap[id];
                if (item) {
                    addToQueue({ ...item, identifier: id });
                    e.currentTarget.classList.add('in-queue');
                    e.currentTarget.textContent = '✓ Hàng đợi';
                }
            });

            card.appendChild(bar);
        });

        renderTagFilterRow();
        applyTagFilterToGrid();
    }

    // =========================================================================
    // 9. Synced EPUB/PDF Reader Progress Section on Home
    // =========================================================================
    function renderReaderProgressOnHome() {
        const sec = document.getElementById('readerProgressHomeSection');
        if (!sec) return;
        const readerMap = loadJSON(STORAGE_READER_PROGRESS, {});
        const docs = Object.entries(readerMap)
            .filter(([, d]) => d && d.title)
            .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0));

        if (docs.length === 0) {
            sec.style.display = 'none';
            sec.innerHTML = '';
            return;
        }

        sec.style.display = 'block';
        sec.innerHTML = `
            <div class="reader-progress-home-header">
                <h3>📖 Sách Chữ EPUB / PDF Đang Đọc (Đồng Bộ Cloudflare)</h3>
                <a href="reader.html" class="flashback-btn">Mở trình đọc sách ↗</a>
            </div>
            <div class="reader-progress-list">
                ${docs.map(([docKey, doc]) => {
                    const pct = Math.min(100, Math.max(0, doc.percent || 0));
                    const hlCount = Array.isArray(doc.highlights) ? doc.highlights.length : 0;
                    const bookId = doc.id || docKey;
                    return `<a href="reader.html?book=${encodeURIComponent(bookId)}" class="reader-progress-card" style="text-decoration:none;color:inherit;display:block;">
                        <div class="reader-progress-card-title">${esc(doc.title)}</div>
                        <div class="reader-progress-card-meta">${esc(doc.format || 'EPUB/PDF')} • ${pct}% • ${hlCount} highlight</div>
                        ${doc.chapterTitle ? `<div class="reader-progress-card-meta" style="color:#00cec9;">${esc(doc.chapterTitle)}</div>` : ''}
                        <div class="reader-progress-bar"><div class="reader-progress-bar-fill" style="width:${pct}%"></div></div>
                    </a>`;
                }).join('')}
            </div>
        `;
    }

    // =========================================================================
    // 10. Event Wiring, Ebook R2 Tab, Shell Navigation & Command Palette (v28)
    // =========================================================================
    function formatR2Bytes(bytes) {
        const b = Number(bytes) || 0;
        if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
        if (b < 1024 * 1024 * 1024) return (b / (1024 * 1024)).toFixed(2) + ' MB';
        return (b / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
    }

    function updateEbooksR2CountBadge() {
        const el = document.getElementById('ebooksR2Count');
        if (el) el.textContent = String(cachedCloudR2Books.length);
    }

    async function fetchCloudR2Books(silent = true) {
        const pin = (localStorage.getItem(STORAGE_SYNC_PIN) || '').trim();
        if (!pin) {
            cachedCloudR2Books = [];
            cachedCloudR2Bytes = 0;
            updateEbooksR2CountBadge();
            return [];
        }
        try {
            const res = await fetch(BOOKS_API_BASE + '?t=' + Date.now(), {
                headers: { 'X-Sync-Pin': pin }
            });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const data = await res.json();
            cachedCloudR2Books = Array.isArray(data.books) ? data.books : [];
            cachedCloudR2Bytes = Number(data.totalBytes) || 0;
            cachedCloudR2Max = Number(data.maxBytes) || (9 * 1024 * 1024 * 1024);
            updateEbooksR2CountBadge();
            return cachedCloudR2Books;
        } catch (err) {
            if (!silent) toast('⚠️ Lỗi tải Ebook Cloud R2: ' + err.message);
            return cachedCloudR2Books;
        }
    }

    function getStatusBadgeText(status) {
        if (status === 'finished') return '✅ Đã xong';
        if (status === 'reading') return '📖 Đang đọc';
        if (status === 'dnf') return '⏸ Tạm dừng';
        if (status === 'rereading') return '🔁 Đọc lại';
        return '🆕 Chưa đọc';
    }

    function renderEbooksR2GridOnly() {
        const grid = document.getElementById('ebooksR2Grid');
        if (!grid) return;

        const linksMap = loadJSON(STORAGE_BOOK_AUDIO_LINKS, {});
        const progressMap = loadJSON(STORAGE_AUDIO_PROGRESS, {});
        const readerProgressMap = loadJSON(STORAGE_READER_PROGRESS, {});
        const q = r2TabSearch.toLowerCase().trim();

        const filtered = cachedCloudR2Books.filter((b) => {
            if (!b) return false;
            if (r2TabFilterStatus !== 'all' && (b.status || 'unread') !== r2TabFilterStatus) return false;
            if (q) {
                const hay = [b.title, b.author, b.format, ...(b.tags || [])].join(' ').toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        grid.innerHTML = '';
        const pin = (localStorage.getItem(STORAGE_SYNC_PIN) || '').trim();
        if (!pin) {
            grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;display:flex;padding:40px 20px;"><h3>Chưa nhập Sync PIN</h3><p>Hãy bấm nút "Đồng bộ" trên góc phải để nhập Sync PIN và xem toàn bộ tủ EPUB/PDF lưu trên Cloudflare R2.</p></div>';
            return;
        }
        if (filtered.length === 0) {
            grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;display:flex;padding:40px 20px;"><h3>Chưa có ebook phù hợp trên R2</h3><p>Mở trang Đọc sách và kéo thả file EPUB/PDF để tự động lưu lên R2 (miễn phí tới 9 GB).</p><a href="reader.html" class="enhance-primary-btn" style="margin-top:10px;text-decoration:none;">⬆️ Tải sách lên ngay</a></div>';
            return;
        }

        filtered.forEach((book) => {
            const card = document.createElement('div');
            card.className = 'ebook-r2-card';
            const rp = readerProgressMap[book.id] || {};
            const pct = Math.min(100, Math.max(0, Number(rp.percent) || 0));
            const linkedAudioId = linksMap[book.id];
            const linkedAudio = linkedAudioId ? progressMap[linkedAudioId] : null;

            const tagsHtml = Array.isArray(book.tags) && book.tags.length
                ? `<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:2px;">${book.tags.slice(0, 4).map((t) => `<span style="font-size:0.68rem;padding:1px 6px;border-radius:6px;background:rgba(108,92,231,0.16);color:#a29bfe;">#${esc(t)}</span>`).join('')}</div>`
                : '';

            card.innerHTML = `
                <div class="ebook-r2-row">
                    ${book.coverDataUrl
                        ? `<img class="ebook-r2-cover" src="${book.coverDataUrl}" alt="${esc(book.title)}">`
                        : `<div class="ebook-r2-cover-fb"><span>${esc(book.format || 'EPUB')}</span><span>📖</span></div>`}
                    <div class="ebook-r2-body">
                        <div class="ebook-r2-title">${esc(book.title || book.fileName)}</div>
                        ${book.author ? `<div class="ebook-r2-meta">${esc(book.author)}</div>` : ''}
                        <div class="ebook-r2-meta">${getStatusBadgeText(book.status)} • ${pct}% • ${formatR2Bytes(book.size)}</div>
                        ${tagsHtml}
                    </div>
                </div>
                ${linkedAudio ? `
                    <div class="ebook-r2-paired-bar">
                        <span>🎧 Gắn audio: ${esc((linkedAudio.title || linkedAudioId).slice(0, 28))}</span>
                        <button type="button" class="flashback-btn" data-unpair="1" title="Gỡ liên kết audio">✕</button>
                    </div>
                ` : ''}
                <div class="ebook-r2-actions">
                    <a href="reader.html?book=${encodeURIComponent(book.id)}" class="enhance-primary-btn" style="padding:8px 12px;font-size:0.8rem;">📖 ${pct > 2 ? 'Đọc tiếp' : 'Đọc mắt'}</a>
                    ${linkedAudio
                        ? '<button type="button" class="flashback-btn" data-play-paired="1">🎧 Nghe sách nói</button>'
                        : '<button type="button" class="flashback-btn" data-pair-audio="1">🔗 Gắn Sách nói</button>'}
                </div>
            `;

            card.querySelector('[data-play-paired]')?.addEventListener('click', () => {
                if (linkedAudio) bridge()?.openPlayerForHistoryItem?.(linkedAudio, true);
            });
            card.querySelector('[data-unpair]')?.addEventListener('click', () => {
                const cur = loadJSON(STORAGE_BOOK_AUDIO_LINKS, {});
                delete cur[book.id];
                saveJSON(STORAGE_BOOK_AUDIO_LINKS, cur, true);
                renderEbooksR2GridOnly();
                toast('Đã gỡ liên kết sách nói');
            });
            card.querySelector('[data-pair-audio]')?.addEventListener('click', () => {
                const list = Object.values(progressMap).filter((p) => p && p.identifier && p.title);
                if (!list.length) {
                    toast('Chưa có sách nói nào trong Tiến trình nghe để ghép đôi');
                    return;
                }
                const menu = list.slice(0, 12).map((a, idx) => `${idx + 1}. ${a.title}`).join('\n');
                const ans = window.prompt(`Chọn số thứ tự Sách nói để ghép với "${book.title}":\n\n${menu}`, '1');
                const num = parseInt(ans || '', 10);
                if (!num || num < 1 || num > Math.min(12, list.length)) return;
                const pickedAudio = list[num - 1];
                const cur = loadJSON(STORAGE_BOOK_AUDIO_LINKS, {});
                cur[book.id] = pickedAudio.identifier;
                saveJSON(STORAGE_BOOK_AUDIO_LINKS, cur, true);
                renderEbooksR2GridOnly();
                toast(`🔗 Đã ghép "${book.title}" ⇄ "${pickedAudio.title}"`);
            });

            grid.appendChild(card);
        });
    }

    async function renderEbooksR2Tab() {
        const container = document.getElementById('contentEbooks');
        if (!container) return;
        await fetchCloudR2Books(true);

        const pct = Math.min(100, (cachedCloudR2Bytes / Math.max(1, cachedCloudR2Max)) * 100);
        if (!document.getElementById('ebooksR2SearchInput')) {
            container.innerHTML = `
                <div class="ebooks-r2-panel">
                    <div class="ebooks-r2-header">
                        <div>
                            <h2 style="margin:0 0 4px;">📚 Tủ Sách Ebook Cloud R2</h2>
                            <div style="font-size:0.84rem;color:var(--text-secondary);" id="ebooksR2QuotaText">Dung lượng R2: ${formatR2Bytes(cachedCloudR2Bytes)} / ${formatR2Bytes(cachedCloudR2Max)} (gói miễn phí $0)</div>
                        </div>
                        <div style="display:flex;gap:8px;flex-wrap:wrap;">
                            <button type="button" id="btnRefreshEbooksR2Tab" class="flashback-btn">🔄 Làm mới Cloud</button>
                            <a href="reader.html" class="enhance-primary-btn" style="text-decoration:none;">⬆️ Tải EPUB/PDF lên</a>
                        </div>
                    </div>
                    <div class="bento-goal-bar"><div class="bento-goal-fill" id="ebooksR2QuotaBar" style="width:${pct.toFixed(2)}%"></div></div>
                    <div class="ebooks-r2-toolbar">
                        <input type="search" id="ebooksR2SearchInput" class="notes-hub-search" value="${esc(r2TabSearch)}" placeholder="Tìm ebook theo tên, tác giả, thẻ...">
                        <div class="notes-hub-filter-pills" id="ebooksR2StatusPills">
                            <button type="button" class="history-pill-btn ${r2TabFilterStatus === 'all' ? 'active' : ''}" data-r2st="all">Tất cả</button>
                            <button type="button" class="history-pill-btn ${r2TabFilterStatus === 'reading' ? 'active' : ''}" data-r2st="reading">📖 Đang đọc</button>
                            <button type="button" class="history-pill-btn ${r2TabFilterStatus === 'unread' ? 'active' : ''}" data-r2st="unread">🆕 Chưa đọc</button>
                            <button type="button" class="history-pill-btn ${r2TabFilterStatus === 'finished' ? 'active' : ''}" data-r2st="finished">✅ Đã xong</button>
                            <button type="button" class="history-pill-btn ${r2TabFilterStatus === 'dnf' ? 'active' : ''}" data-r2st="dnf">⏸ Tạm dừng</button>
                            <button type="button" class="history-pill-btn ${r2TabFilterStatus === 'rereading' ? 'active' : ''}" data-r2st="rereading">🔁 Đọc lại</button>
                        </div>
                    </div>
                    <div class="ebooks-r2-grid" id="ebooksR2Grid"></div>
                </div>
            `;
            document.getElementById('ebooksR2SearchInput')?.addEventListener('input', (e) => {
                r2TabSearch = e.target.value;
                renderEbooksR2GridOnly();
            });
            document.getElementById('ebooksR2StatusPills')?.querySelectorAll('[data-r2st]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    r2TabFilterStatus = btn.dataset.r2st || 'all';
                    document.getElementById('ebooksR2StatusPills').querySelectorAll('[data-r2st]').forEach((b) => {
                        b.classList.toggle('active', b.dataset.r2st === r2TabFilterStatus);
                    });
                    renderEbooksR2GridOnly();
                });
            });
            document.getElementById('btnRefreshEbooksR2Tab')?.addEventListener('click', async () => {
                await fetchCloudR2Books(false);
                renderEbooksR2Tab();
            });
        } else {
            const qt = document.getElementById('ebooksR2QuotaText');
            const qb = document.getElementById('ebooksR2QuotaBar');
            if (qt) qt.textContent = `Dung lượng R2: ${formatR2Bytes(cachedCloudR2Bytes)} / ${formatR2Bytes(cachedCloudR2Max)} (gói miễn phí $0)`;
            if (qb) qb.style.width = pct.toFixed(2) + '%';
        }

        renderEbooksR2GridOnly();
    }

    function syncCompactHeroAndNav(activeTab) {
        const searchSec = document.getElementById('searchResultsSection');
        const searching = searchSec && searchSec.style.display !== 'none';
        const tabName = activeTab || document.querySelector('.tab.active')?.dataset?.tab || 'history';
        const shouldCompact = searching || tabName !== 'explore';
        document.body.classList.toggle('compact-hero', Boolean(shouldCompact));

        document.querySelectorAll('.mobile-nav-btn[data-mob-tab]').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.mobTab === tabName);
        });
    }

    function initShellNavigation() {
        const moreSheet = document.getElementById('mobileMoreSheet');
        const closeSheet = () => { if (moreSheet) moreSheet.style.display = 'none'; };

        document.querySelectorAll('[data-mob-tab]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const target = btn.dataset.mobTab;
                closeSheet();
                if (target) bridge()?.switchTab?.(target);
            });
        });

        document.getElementById('btnMobileMoreNav')?.addEventListener('click', () => {
            if (!moreSheet) return;
            moreSheet.style.display = moreSheet.style.display === 'none' ? 'block' : 'none';
        });
        document.getElementById('mobileMoreBackdrop')?.addEventListener('click', closeSheet);

        const searchSec = document.getElementById('searchResultsSection');
        if (searchSec && typeof MutationObserver !== 'undefined') {
            new MutationObserver(() => syncCompactHeroAndNav()).observe(searchSec, { attributes: true, attributeFilter: ['style'] });
        }
        syncCompactHeroAndNav();
    }

    function initCommandPalette() {
        const root = document.getElementById('enhancementsModalsRoot');
        if (!root || document.getElementById('cmdPaletteOverlay')) return;
        const wrap = document.createElement('div');
        wrap.id = 'cmdPaletteOverlay';
        wrap.className = 'cmd-palette-overlay';
        wrap.style.display = 'none';
        wrap.innerHTML = `
            <div class="cmd-palette-card" role="dialog" aria-label="Tìm nhanh toàn cục">
                <div class="cmd-palette-head">
                    <span>⚡</span>
                    <input type="text" id="cmdPaletteInput" class="cmd-palette-input" placeholder="Tìm Ebook R2, Sách nói, Highlight, Ghi chú hoặc gõ lệnh...">
                    <button type="button" id="btnCloseCmdPalette" class="flashback-btn">ESC</button>
                </div>
                <div class="cmd-palette-list" id="cmdPaletteList"></div>
            </div>
        `;
        root.appendChild(wrap);

        const input = document.getElementById('cmdPaletteInput');
        const listEl = document.getElementById('cmdPaletteList');
        let activeIdx = 0;
        let currentItems = [];

        function buildItems(query) {
            const q = (query || '').toLowerCase().trim();
            const items = [];

            cachedCloudR2Books.forEach((b) => {
                items.push({
                    kind: 'Ebook R2',
                    title: b.title || b.fileName,
                    sub: b.author || b.format,
                    search: `${b.title} ${b.author} ${(b.tags || []).join(' ')}`.toLowerCase(),
                    run: () => { window.location.href = `reader.html?book=${encodeURIComponent(b.id)}`; }
                });
            });

            const progMap = loadJSON(STORAGE_AUDIO_PROGRESS, {});
            Object.values(progMap).forEach((a) => {
                if (!a || !a.identifier || !a.title) return;
                items.push({
                    kind: 'Sách nói',
                    title: a.title,
                    sub: a.author || `${Math.round(a.percent || 0)}%`,
                    search: `${a.title} ${a.author || ''}`.toLowerCase(),
                    run: () => { bridge()?.openPlayerForHistoryItem?.(a, true); }
                });
            });

            collectAllNotes().slice(0, 80).forEach((n) => {
                items.push({
                    kind: n.kindLabel || 'Ghi chú',
                    title: n.text.slice(0, 72) + (n.text.length > 72 ? '…' : ''),
                    sub: n.bookTitle,
                    search: `${n.text} ${n.bookTitle} ${n.author || ''}`.toLowerCase(),
                    run: () => {
                        notesHubSearch = n.text.slice(0, 28);
                        bridge()?.switchTab?.('notes-hub');
                        setTimeout(() => {
                            const inp = document.getElementById('notesHubSearchInput');
                            if (inp) { inp.value = notesHubSearch; renderNotesHubGridOnly(); }
                        }, 50);
                    }
                });
            });

            [
                { kind: 'Đi tới', title: 'Mở Trình đọc EPUB / PDF (reader.html)', sub: 'Tải lên hoặc đọc sách chữ', run: () => { window.location.href = 'reader.html'; } },
                { kind: 'Đi tới', title: 'Tab Tủ Sách Ebook Cloud R2', sub: 'Quản lý ebook & ghép đôi sách nói', run: () => bridge()?.switchTab?.('ebooks') },
                { kind: 'Hành động', title: 'Xuất toàn bộ Ghi chú ra Markdown (.md)', sub: 'Tương thích Obsidian / Notion', run: () => exportNotesAsMarkdown() },
                { kind: 'Đi tới', title: 'Ôn tập Flashcard (Kho Ghi chú)', sub: 'Spaced Repetition', run: () => { notesFlashcardOpen = true; bridge()?.switchTab?.('notes-hub'); } },
                { kind: 'Hành động', title: 'Mở Đồng bộ Cloudflare', sub: 'Sync PIN & Sao lưu JSON', run: () => document.getElementById('btnOpenSyncModal')?.click() }
            ].forEach((act) => {
                items.push({ ...act, search: `${act.title} ${act.sub}`.toLowerCase() });
            });

            return q ? items.filter((it) => it.search.includes(q)).slice(0, 25) : items.slice(0, 14);
        }

        function renderList() {
            currentItems = buildItems(input.value);
            if (activeIdx >= currentItems.length) activeIdx = 0;
            listEl.innerHTML = '';
            if (!currentItems.length) {
                listEl.innerHTML = '<div style="padding:20px;text-align:center;color:var(--text-secondary);font-size:0.86rem;">Không tìm thấy kết quả phù hợp.</div>';
                return;
            }
            currentItems.forEach((it, idx) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'cmd-palette-item' + (idx === activeIdx ? ' is-active' : '');
                btn.innerHTML = `
                    <div style="min-width:0;">
                        <div style="font-size:0.88rem;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(it.title)}</div>
                        ${it.sub ? `<div style="font-size:0.74rem;color:var(--text-secondary);">${esc(it.sub)}</div>` : ''}
                    </div>
                    <span class="cmd-palette-kind">${esc(it.kind)}</span>
                `;
                btn.addEventListener('click', () => {
                    closePalette();
                    it.run();
                });
                listEl.appendChild(btn);
            });
        }

        function openPalette() {
            wrap.style.display = 'flex';
            input.value = '';
            activeIdx = 0;
            renderList();
            setTimeout(() => input.focus(), 30);
        }

        function closePalette() {
            wrap.style.display = 'none';
        }

        document.getElementById('btnOpenCmdPalette')?.addEventListener('click', openPalette);
        document.getElementById('btnMobileMoreCmd')?.addEventListener('click', () => {
            const ms = document.getElementById('mobileMoreSheet');
            if (ms) ms.style.display = 'none';
            openPalette();
        });
        document.getElementById('btnCloseCmdPalette')?.addEventListener('click', closePalette);
        wrap.addEventListener('click', (e) => {
            if (e.target === wrap) closePalette();
        });
        input.addEventListener('input', () => {
            activeIdx = 0;
            renderList();
        });
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') { closePalette(); return; }
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (currentItems.length) { activeIdx = (activeIdx + 1) % currentItems.length; renderList(); }
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (currentItems.length) { activeIdx = (activeIdx - 1 + currentItems.length) % currentItems.length; renderList(); }
            } else if (e.key === 'Enter' && currentItems[activeIdx]) {
                e.preventDefault();
                const picked = currentItems[activeIdx];
                closePalette();
                picked.run();
            }
        });

        document.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                if (wrap.style.display === 'none') openPalette();
                else closePalette();
            } else if (e.key === 'Escape' && wrap.style.display !== 'none') {
                closePalette();
            }
        });
    }

    function init() {
        initPWA();
        initOledToggle();
        injectEnhancementModals();
        initShellNavigation();
        initCommandPalette();
        initMediaSessionHandlers();
        bindDrivingEvents();
        bindAudioToolsEvents();
        bindImportAudioEvents();
        bindVoiceNoteButtons();
        bindAiCompanionEvents();

        updateNotesHubBadge();
        renderDailyFlashback();
        enhanceHistoryCards();
        renderReaderProgressOnHome();
        fetchCloudR2Books(true).then(() => {
            renderDailyFlashback();
        });

        window.addEventListener('plainreader:historyrendered', () => {
            enhanceHistoryCards();
            renderDailyFlashback();
            updateNotesHubBadge();
        });

        window.addEventListener('plainreader:playstate', (e) => {
            updateMediaSession();
            syncDrivingUI();
            if (!e?.detail?.isPlaying) flushListeningSeconds();
        });

        window.addEventListener('plainreader:timeupdate', (e) => {
            const d = e?.detail;
            if (!d) return;
            updateMediaSession(d);
            syncDrivingUI(d);
            if (d.isPlaying) {
                const now = Date.now();
                if (lastTickTimestamp > 0 && now - lastTickTimestamp < 5000) {
                    listeningSecondsBuffer += Math.round((now - lastTickTimestamp) / 1000);
                    if (listeningSecondsBuffer >= 15) flushListeningSeconds();
                }
                lastTickTimestamp = now;
            } else {
                lastTickTimestamp = 0;
            }
        });

        window.addEventListener('plainreader:tabchange', (e) => {
            const tab = e?.detail?.tab;
            syncCompactHeroAndNav(tab);
            if (tab === 'notes-hub') renderNotesHub();
            else if (tab === 'stats') renderStatsDashboard();
            else if (tab === 'ebooks') renderEbooksR2Tab();
            else if (tab === 'history') {
                renderDailyFlashback();
                enhanceHistoryCards();
                renderReaderProgressOnHome();
            }
        });

        window.addEventListener('plainreader:synced', () => {
            updateNotesHubBadge();
            fetchCloudR2Books(true).then(() => {
                renderDailyFlashback();
                if (document.getElementById('contentEbooks')?.classList.contains('active')) renderEbooksR2Tab();
            });
            enhanceHistoryCards();
            renderReaderProgressOnHome();
            if (document.getElementById('contentNotesHub')?.classList.contains('active')) renderNotesHub();
            if (document.getElementById('contentStats')?.classList.contains('active')) renderStatsDashboard();
        });

        document.addEventListener('visibilitychange', () => {
            if (document.hidden) flushListeningSeconds();
        });
        window.addEventListener('beforeunload', flushListeningSeconds);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})(window, document);
