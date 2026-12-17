/**
 * PlainReader — EPUB & PDF to Plain Text with Chapter Sidebar
 * Client-side only, no server needed.
 */

(function () {
    'use strict';

    // =========================================
    // DOM Elements
    // =========================================
    const uploadSection = document.getElementById('uploadSection');
    const readerSection = document.getElementById('readerSection');
    const loadingOverlay = document.getElementById('loadingOverlay');
    const loadingText = document.getElementById('loadingText');
    const progressFill = document.getElementById('progressFill');
    const dropZone = document.getElementById('dropZone');
    const fileInput = document.getElementById('fileInput');
    const readerContent = document.getElementById('readerContent');
    const headerActions = document.getElementById('headerActions');
    const fileNameEl = document.getElementById('fileName');
    const wordCountEl = document.getElementById('wordCount');
    const charCountEl = document.getElementById('charCount');
    const fontSizeDisplay = document.getElementById('fontSizeDisplay');
    const scrollTopBtn = document.getElementById('scrollTopBtn');
    const savedBooksShelf = document.getElementById('savedBooksShelf');
    const btnToggleViewMode = document.getElementById('btnToggleViewMode');
    const chapterNavTop = document.getElementById('chapterNavTop');
    const chapterNavBottom = document.getElementById('chapterNavBottom');
    const ttsEngineStatus = document.getElementById('ttsEngineStatus');

    // Sidebar elements
    const sidebar = document.getElementById('sidebar');
    const sidebarOverlay = document.getElementById('sidebarOverlay');
    const chapterList = document.getElementById('chapterList');
    const chapterSearch = document.getElementById('chapterSearch');
    const visibleCountEl = document.getElementById('visibleCount');
    const btnToggleSidebar = document.getElementById('btnToggleSidebar');
    const btnShowAll = document.getElementById('btnShowAll');
    const btnHideAll = document.getElementById('btnHideAll');

    // Buttons
    const btnFontDecrease = document.getElementById('btnFontDecrease');
    const btnFontIncrease = document.getElementById('btnFontIncrease');
    const btnThemeToggle = document.getElementById('btnThemeToggle');
    const btnNewFile = document.getElementById('btnNewFile');

    // State
    let currentFontSize = 18;
    const MIN_FONT_SIZE = 12;
    const MAX_FONT_SIZE = 32;
    let chapters = []; // { id, title, content, visible }
    let currentFileMeta = null; // { id, title, format }
    let viewMode = localStorage.getItem('plainreader-viewmode') === 'all' ? 'all' : 'single';
    let activeChapterIndex = 0;

    // IndexedDB Shelf Constants
    const BOOKS_DB_NAME = 'PlainReaderBooksDB';
    const BOOKS_STORE_NAME = 'books';

    // TTS & Synced Progress State
    const STORAGE_READER_PROGRESS = 'plainreader-reader-progress';
    const STORAGE_SYNC_PIN = 'plainreader-sync-pin';
    const STORAGE_TTS_VOICE = 'plainreader-tts-voice';
    const STORAGE_TTS_SPEED = 'plainreader-tts-speed';
    const TTS_ENDPOINT = 'https://plainreader-sync.dinoleeht2m.workers.dev/tts';
    const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
    const readerAudio = typeof Audio !== 'undefined' ? new Audio() : null;
    if (readerAudio) {
        readerAudio.preload = 'auto';
        readerAudio.playsInline = true;
    }
    const ttsAudioCache = new Map();
    let ttsParagraphs = [];
    let ttsIndex = 0;
    let ttsActive = false;
    let ttsLastSavedAt = 0;
    let ttsRunId = 0;
    let ttsAbortCtrl = null;
    let iosAudioUnlocked = false;
    let lastSpokenChapterKey = '';
    let lastSpokenParaIndex = -1;

    // =========================================
    // PDF.js Worker Setup
    // =========================================
    if (typeof pdfjsLib !== 'undefined') {
        pdfjsLib.GlobalWorkerOptions.workerSrc =
            'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }

    // =========================================
    // Theme
    // =========================================
    function applyTheme(theme) {
        document.documentElement.setAttribute('data-theme', theme);
        try {
            localStorage.setItem('plainreader-theme', theme);
        } catch (e) {}
        if (btnThemeToggle) {
            const isLight = theme === 'light';
            btnThemeToggle.setAttribute('title', isLight ? 'Chuyển sang giao diện tối' : 'Chuyển sang giao diện sáng');
            btnThemeToggle.setAttribute('aria-label', isLight ? 'Chuyển sang giao diện tối' : 'Chuyển sang giao diện sáng');
        }
    }

    function initTheme() {
        try {
            const saved = localStorage.getItem('plainreader-theme');
            if (saved) {
                applyTheme(saved);
            } else {
                applyTheme('dark');
            }
        } catch (e) {
            applyTheme('dark');
        }
    }

    function toggleTheme() {
        const current = document.documentElement.getAttribute('data-theme') || 'dark';
        const next = current === 'light' ? 'dark' : 'light';
        applyTheme(next);
    }

    initTheme();

    if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    window.addEventListener('storage', (e) => {
        if (e.key === 'plainreader-theme' && e.newValue) {
            applyTheme(e.newValue);
        }
    });

    // =========================================
    // Sidebar
    // =========================================
    function openSidebar() {
        sidebar.classList.add('open');
        sidebarOverlay.classList.add('active');
    }

    function closeSidebar() {
        sidebar.classList.remove('open');
        sidebarOverlay.classList.remove('active');
    }

    function toggleSidebar() {
        if (sidebar.classList.contains('open')) {
            closeSidebar();
        } else {
            openSidebar();
        }
    }

    btnToggleSidebar.addEventListener('click', toggleSidebar);
    sidebarOverlay.addEventListener('click', closeSidebar);

    // =========================================
    // Chapter Management
    // =========================================
    function renderChapterList(filter) {
        chapterList.innerHTML = '';
        const query = (filter || '').toLowerCase();

        chapters.forEach((ch, index) => {
            if (query && !ch.title.toLowerCase().includes(query)) return;

            const isCurrent = viewMode === 'single' && index === activeChapterIndex;
            const li = document.createElement('li');
            li.className = 'chapter-item' + (ch.visible ? '' : ' hidden-chapter') + (isCurrent ? ' active' : '');
            li.dataset.index = index;

            // Eye toggle button
            const toggle = document.createElement('button');
            toggle.className = 'chapter-toggle' + (ch.visible ? '' : ' is-hidden');
            toggle.title = ch.visible ? 'Ẩn chương này' : 'Hiện chương này';
            toggle.innerHTML = ch.visible
                ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>'
                : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';

            toggle.addEventListener('click', (e) => {
                e.stopPropagation();
                ch.visible = !ch.visible;
                renderChapterList(chapterSearch.value);
                renderReaderContent();
                updateSidebarToggleIndicator();
            });

            // Chapter info
            const info = document.createElement('div');
            info.className = 'chapter-info';

            const num = document.createElement('div');
            num.className = 'chapter-number';
            num.textContent = 'Chương ' + (index + 1);

            const title = document.createElement('div');
            title.className = 'chapter-title';
            title.textContent = ch.title;
            title.title = ch.title;

            info.appendChild(num);
            info.appendChild(title);

            li.appendChild(toggle);
            li.appendChild(info);

            // Click to jump to chapter
            li.addEventListener('click', () => {
                if (!ch.visible) {
                    ch.visible = true;
                }
                goToChapter(index, { scrollTarget: viewMode === 'all' });
                // Close sidebar on mobile
                if (window.innerWidth < 768) {
                    closeSidebar();
                }
            });

            chapterList.appendChild(li);
        });

        updateVisibleCount();
    }

    function updateVisibleCount() {
        const visible = chapters.filter((c) => c.visible).length;
        visibleCountEl.textContent = visible + '/' + chapters.length + ' chương đang hiện';
    }

    function updateSidebarToggleIndicator() {
        const hiddenCount = chapters.filter((c) => !c.visible).length;
        if (hiddenCount > 0) {
            btnToggleSidebar.classList.add('has-hidden');
        } else {
            btnToggleSidebar.classList.remove('has-hidden');
        }
    }

    // Show all chapters
    btnShowAll.addEventListener('click', () => {
        chapters.forEach((c) => (c.visible = true));
        renderChapterList(chapterSearch.value);
        renderReaderContent();
        updateSidebarToggleIndicator();
    });

    // Hide all chapters
    btnHideAll.addEventListener('click', () => {
        chapters.forEach((c) => (c.visible = false));
        renderChapterList(chapterSearch.value);
        renderReaderContent();
        updateSidebarToggleIndicator();
    });

    // Search filter
    chapterSearch.addEventListener('input', () => {
        renderChapterList(chapterSearch.value);
    });

    function findFirstVisibleChapterIndex(fromIdx = 0) {
        for (let i = Math.max(0, fromIdx); i < chapters.length; i++) {
            if (chapters[i] && chapters[i].visible) return i;
        }
        return chapters.findIndex((c) => c.visible);
    }

    function findAdjacentVisibleChapter(fromIdx, step) {
        let i = fromIdx + step;
        while (i >= 0 && i < chapters.length) {
            if (chapters[i] && chapters[i].visible) return i;
            i += step;
        }
        return -1;
    }

    function goToChapter(index, opts = {}) {
        if (!chapters[index]) return;
        const wasPlaying = ttsActive;
        if (ttsActive && !opts.keepPlaying) {
            stopTtsPlayback();
        }
        if (!chapters[index].visible) chapters[index].visible = true;
        activeChapterIndex = index;
        renderChapterList(chapterSearch.value);
        renderReaderContent();
        updateSidebarToggleIndicator();

        if (opts.scrollTarget && viewMode === 'all') {
            setTimeout(() => {
                const block = document.getElementById('chapter-' + chapters[index].id);
                if (block) block.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 80);
        } else {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }

        if (opts.autoPlayFromStart && (wasPlaying || opts.forcePlay)) {
            ttsActive = true;
            ttsIndex = 0;
            if (btnTtsToggle) btnTtsToggle.textContent = '⏸ Tạm dừng';
            if (btnTtsStop) btnTtsStop.style.display = 'inline-flex';
            speakCurrentParagraph();
        } else {
            persistCurrentReadingProgress(true, 0);
        }
    }

    function renderChapterNavBars() {
        const bars = [chapterNavTop, chapterNavBottom].filter(Boolean);
        const visibleCount = chapters.filter((c) => c.visible).length;
        if (viewMode !== 'single' || visibleCount <= 1 || !chapters[activeChapterIndex]) {
            bars.forEach((b) => { b.style.display = 'none'; b.innerHTML = ''; });
            return;
        }
        const prevIdx = findAdjacentVisibleChapter(activeChapterIndex, -1);
        const nextIdx = findAdjacentVisibleChapter(activeChapterIndex, 1);
        const ch = chapters[activeChapterIndex];
        const infoText = `Chương ${activeChapterIndex + 1}/${chapters.length}: ${ch.title || ''}`;

        bars.forEach((bar) => {
            bar.style.display = 'flex';
            bar.innerHTML = '';

            const btnPrev = document.createElement('button');
            btnPrev.type = 'button';
            btnPrev.className = 'chapter-nav-btn';
            btnPrev.textContent = '← Chương trước';
            btnPrev.disabled = prevIdx < 0;
            btnPrev.addEventListener('click', () => {
                if (prevIdx >= 0) goToChapter(prevIdx);
            });

            const info = document.createElement('div');
            info.className = 'chapter-nav-info';
            info.textContent = infoText;
            info.title = infoText;

            const btnNext = document.createElement('button');
            btnNext.type = 'button';
            btnNext.className = 'chapter-nav-btn';
            btnNext.textContent = 'Chương sau →';
            btnNext.disabled = nextIdx < 0;
            btnNext.addEventListener('click', () => {
                if (nextIdx >= 0) goToChapter(nextIdx);
            });

            bar.appendChild(btnPrev);
            bar.appendChild(info);
            bar.appendChild(btnNext);
        });
    }

    function updateViewModeButton() {
        if (!btnToggleViewMode) return;
        btnToggleViewMode.textContent = viewMode === 'single' ? '📖 Từng chương' : '📜 Toàn bộ';
    }

    // =========================================
    // Render Reader Content
    // =========================================
    function renderReaderContent() {
        readerContent.innerHTML = '';
        updateViewModeButton();

        const visibleChapters = chapters.filter((c) => c.visible);

        if (visibleChapters.length === 0) {
            renderChapterNavBars();
            readerContent.innerHTML =
                '<div style="text-align:center; padding:60px 20px; color:var(--text-muted); font-family:var(--font-sans);">' +
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="48" height="48" style="margin-bottom:16px; opacity:0.4;"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>' +
                '<p style="font-size:1rem; margin-bottom:8px;">Tất cả chương đã bị ẩn</p>' +
                '<p style="font-size:0.85rem;">Mở sidebar và nhấn vào biểu tượng 👁 để hiện chương</p>' +
                '</div>';
            updateStats('');
            return;
        }

        if (viewMode === 'single') {
            if (!chapters[activeChapterIndex] || !chapters[activeChapterIndex].visible) {
                const firstVis = findFirstVisibleChapterIndex(0);
                if (firstVis >= 0) activeChapterIndex = firstVis;
            }
        }

        const chaptersToRender = viewMode === 'single'
            ? [chapters[activeChapterIndex]].filter(Boolean)
            : visibleChapters;

        renderChapterNavBars();

        const savedRec = getCurrentBookRecord();
        const savedHighlights = savedRec?.highlights || [];
        const highlightedSet = new Set(savedHighlights.map(h => h.text));
        let allText = '';

        chaptersToRender.forEach((ch) => {
            const chIdx = chapters.indexOf(ch);
            const block = document.createElement('div');
            block.className = 'chapter-block';
            block.id = 'chapter-' + ch.id;

            // Chapter header
            const header = document.createElement('div');
            header.className = 'chapter-block-header';

            const label = document.createElement('span');
            label.className = 'chapter-block-label';
            label.textContent = 'Chương ' + (chIdx + 1);

            const title = document.createElement('span');
            title.className = 'chapter-block-title';
            title.textContent = ch.title;

            header.appendChild(label);
            header.appendChild(title);
            block.appendChild(header);

            // Split chapter content into interactive paragraphs for TTS & Highlighting
            const rawParas = (ch.content || '').split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
            rawParas.forEach((paraText, pIdx) => {
                const p = document.createElement('p');
                p.className = 'reader-paragraph';
                if (highlightedSet.has(paraText)) {
                    p.classList.add('reader-highlighted');
                }
                p.dataset.chapterIndex = String(chIdx);
                p.dataset.chapterTitle = ch.title || '';
                p.dataset.paraIdx = String(pIdx);
                p.textContent = paraText;
                p.title = 'Nhấn để đọc từ đoạn này (khi bật AI TTS) hoặc bôi đen để lưu Highlight';
                p.addEventListener('click', () => {
                    if (ttsActive) {
                        const idx = ttsParagraphs.indexOf(p);
                        if (idx >= 0) {
                            ttsIndex = idx;
                            speakCurrentParagraph();
                        }
                    }
                });
                block.appendChild(p);
            });

            readerContent.appendChild(block);
            allText += ch.content + '\n\n';
        });

        ttsParagraphs = Array.from(readerContent.querySelectorAll('.reader-paragraph'));
        renderReaderHighlightsDrawer();
        updateStats(viewMode === 'single' ? visibleChapters.map(c => c.content).join('\n\n') : allText);
    }

    function updateStats(text) {
        const chars = text.trim().length;
        const words = text
            .trim()
            .split(/\s+/)
            .filter((w) => w.length > 0).length;

        charCountEl.textContent = chars.toLocaleString('vi-VN') + ' ký tự';
        wordCountEl.textContent = words.toLocaleString('vi-VN') + ' từ';
    }

    // =========================================
    // File Input & Drag/Drop
    // =========================================
    dropZone.addEventListener('click', () => fileInput.click());

    fileInput.addEventListener('change', (e) => {
        if (e.target.files.length > 0) {
            handleFile(e.target.files[0]);
        }
    });

    dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.classList.add('drag-over');
    });

    dropZone.addEventListener('dragleave', () => {
        dropZone.classList.remove('drag-over');
    });

    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('drag-over');
        if (e.dataTransfer.files.length > 0) {
            handleFile(e.dataTransfer.files[0]);
        }
    });

    // =========================================
    // File Handler
    // =========================================
    async function handleFile(file) {
        const ext = file.name.split('.').pop().toLowerCase();

        if (ext !== 'epub' && ext !== 'pdf') {
            alert('Chỉ hỗ trợ file EPUB hoặc PDF.');
            return;
        }

        showLoading('Đang đọc file...');
        setProgress(10);

        try {
            chapters = [];

            if (ext === 'epub') {
                chapters = await parseEpub(file);
            } else if (ext === 'pdf') {
                chapters = await parsePdf(file);
            }

            setProgress(90);
            loadingText.textContent = 'Đang hiển thị văn bản...';

            await sleep(200);

            fileNameEl.textContent = file.name;
            currentFileMeta = {
                id: 'reader_' + file.name.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 64),
                title: file.name.replace(/\.[^.]+$/, ''),
                format: ext.toUpperCase()
            };
            activeChapterIndex = 0;

            await saveBookToShelf({
                id: currentFileMeta.id,
                title: currentFileMeta.title,
                fileName: file.name,
                format: currentFileMeta.format,
                chapters: chapters,
                lastOpenedAt: Date.now()
            });

            const savedRec = getCurrentBookRecord();
            if (savedRec && typeof savedRec.chapterIndex === 'number' && chapters[savedRec.chapterIndex]) {
                activeChapterIndex = savedRec.chapterIndex;
            }

            renderChapterList('');
            renderReaderContent();
            updateSidebarToggleIndicator();

            setProgress(100);
            await sleep(250);
            hideLoading();
            showReader();
            restoreSavedReadingPosition();
        } catch (err) {
            hideLoading();
            console.error('Error processing file:', err);
            alert('Lỗi khi xử lý file: ' + err.message);
        }
    }

    // =========================================
    // EPUB Parser
    // =========================================
    async function parseEpub(file) {
        loadingText.textContent = 'Đang giải nén EPUB...';
        setProgress(20);

        const arrayBuffer = await file.arrayBuffer();
        const zip = await JSZip.loadAsync(arrayBuffer);

        setProgress(30);
        loadingText.textContent = 'Đang tìm nội dung...';

        // Read container.xml to find the OPF file
        let opfPath = '';
        const containerFile = zip.file('META-INF/container.xml');

        if (containerFile) {
            const containerXml = await containerFile.async('string');
            const parser = new DOMParser();
            const containerDoc = parser.parseFromString(containerXml, 'application/xml');
            const rootfile = containerDoc.querySelector('rootfile');
            if (rootfile) {
                opfPath = rootfile.getAttribute('full-path');
            }
        }

        // Parse OPF to get spine order and TOC
        let contentFiles = [];
        let tocTitles = {};

        if (opfPath) {
            const opfFile = zip.file(opfPath);
            if (opfFile) {
                const opfXml = await opfFile.async('string');
                const parser = new DOMParser();
                const opfDoc = parser.parseFromString(opfXml, 'application/xml');

                const opfDir = opfPath.includes('/')
                    ? opfPath.substring(0, opfPath.lastIndexOf('/') + 1)
                    : '';

                // Build manifest map
                const manifest = {};
                const manifestItems = opfDoc.querySelectorAll('manifest item');
                manifestItems.forEach((item) => {
                    const id = item.getAttribute('id');
                    const href = item.getAttribute('href');
                    const mediaType = item.getAttribute('media-type');
                    manifest[id] = { href, mediaType };
                });

                // Try to find and parse TOC (NCX or NAV)
                tocTitles = await parseToc(zip, opfDoc, manifest, opfDir);

                // Read spine order
                const spineItems = opfDoc.querySelectorAll('spine itemref');
                spineItems.forEach((itemref) => {
                    const idref = itemref.getAttribute('idref');
                    if (manifest[idref]) {
                        const entry = manifest[idref];
                        if (
                            entry.mediaType === 'application/xhtml+xml' ||
                            entry.mediaType === 'text/html'
                        ) {
                            contentFiles.push({
                                path: opfDir + entry.href,
                                href: entry.href,
                            });
                        }
                    }
                });
            }
        }

        // Fallback: find all html/xhtml files
        if (contentFiles.length === 0) {
            zip.forEach((relativePath, zipEntry) => {
                if (
                    !zipEntry.dir &&
                    (relativePath.endsWith('.xhtml') ||
                        relativePath.endsWith('.html') ||
                        relativePath.endsWith('.htm'))
                ) {
                    contentFiles.push({ path: relativePath, href: relativePath });
                }
            });
            contentFiles.sort((a, b) => a.path.localeCompare(b.path));
        }

        setProgress(50);
        loadingText.textContent = 'Đang trích xuất văn bản...';

        // Extract text from each file as a chapter
        const result = [];
        const total = contentFiles.length;

        for (let i = 0; i < contentFiles.length; i++) {
            const fileEntry = contentFiles[i];
            const contentFile = zip.file(fileEntry.path);

            if (contentFile) {
                const html = await contentFile.async('string');
                const text = htmlToText(html);
                const trimmed = cleanChapterText(text);

                if (trimmed) {
                    // Try to find title from TOC, or extract from HTML heading, or use filename
                    let title =
                        tocTitles[fileEntry.href] ||
                        extractTitleFromHtml(html) ||
                        fileEntry.href.replace(/^.*\//, '').replace(/\.\w+$/, '');

                    result.push({
                        id: 'ch-' + i,
                        title: title,
                        content: trimmed,
                        visible: true,
                    });
                }
            }

            setProgress(50 + Math.round((i / total) * 35));
        }

        return result;
    }

    /**
     * Try to parse the TOC (NCX or EPUB3 NAV) to get chapter titles
     */
    async function parseToc(zip, opfDoc, manifest, opfDir) {
        const titles = {};

        // Try NCX (EPUB2)
        const spineEl = opfDoc.querySelector('spine');
        const tocId = spineEl ? spineEl.getAttribute('toc') : null;

        if (tocId && manifest[tocId]) {
            const ncxPath = opfDir + manifest[tocId].href;
            const ncxFile = zip.file(ncxPath);
            if (ncxFile) {
                const ncxXml = await ncxFile.async('string');
                const parser = new DOMParser();
                const ncxDoc = parser.parseFromString(ncxXml, 'application/xml');
                const navPoints = ncxDoc.querySelectorAll('navPoint');
                navPoints.forEach((np) => {
                    const label = np.querySelector('navLabel text');
                    const content = np.querySelector('content');
                    if (label && content) {
                        let src = content.getAttribute('src');
                        // Remove fragment
                        src = src.split('#')[0];
                        titles[src] = label.textContent.trim();
                    }
                });
            }
        }

        // Try NAV (EPUB3)
        for (const [id, entry] of Object.entries(manifest)) {
            if (entry.mediaType === 'application/xhtml+xml') {
                const props = opfDoc.querySelector('manifest item[id="' + id + '"]');
                if (props && props.getAttribute('properties') === 'nav') {
                    const navPath = opfDir + entry.href;
                    const navFile = zip.file(navPath);
                    if (navFile) {
                        const navHtml = await navFile.async('string');
                        const parser = new DOMParser();
                        const navDoc = parser.parseFromString(navHtml, 'text/html');
                        const links = navDoc.querySelectorAll('nav a, nav[epub\\:type="toc"] a');
                        links.forEach((a) => {
                            let href = a.getAttribute('href');
                            if (href) {
                                href = href.split('#')[0];
                                const text = a.textContent.trim();
                                if (text && !titles[href]) {
                                    titles[href] = text;
                                }
                            }
                        });
                    }
                }
            }
        }

        return titles;
    }

    /**
     * Extract first heading from HTML as title
     */
    function extractTitleFromHtml(html) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(html, 'text/html');
        const heading =
            doc.querySelector('h1') ||
            doc.querySelector('h2') ||
            doc.querySelector('h3') ||
            doc.querySelector('title');

        if (heading) {
            const text = heading.textContent.trim();
            if (text && text.length < 200) return text;
        }
        return null;
    }

    /**
     * Convert HTML string to plain text
     */
    function htmlToText(html) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(html, 'text/html');
        doc.querySelectorAll('script, style, link, meta').forEach((el) => el.remove());
        return extractText(doc.body);
    }

    function extractText(node) {
        if (!node) return '';

        const blocks = [
            'P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
            'LI', 'TR', 'BLOCKQUOTE', 'PRE', 'SECTION', 'ARTICLE',
            'HEADER', 'FOOTER', 'ASIDE', 'FIGCAPTION',
        ];

        let result = '';

        for (const child of node.childNodes) {
            if (child.nodeType === Node.TEXT_NODE) {
                result += child.textContent;
            } else if (child.nodeType === Node.ELEMENT_NODE) {
                const tag = child.tagName;
                if (tag === 'BR') {
                    result += '\n';
                } else if (blocks.includes(tag)) {
                    const inner = extractText(child).trim();
                    if (inner) {
                        result += '\n\n' + inner + '\n\n';
                    }
                } else {
                    result += extractText(child);
                }
            }
        }

        return result;
    }

    // =========================================
    // PDF Parser
    // =========================================
    async function parsePdf(file) {
        loadingText.textContent = 'Đang tải PDF...';
        setProgress(20);

        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        const numPages = pdf.numPages;

        // Try to get PDF outline (bookmarks) for chapter detection
        let outline = [];
        try {
            outline = await pdf.getOutline();
        } catch (e) {
            outline = null;
        }

        loadingText.textContent = 'Đang trích xuất văn bản...';
        setProgress(30);

        // Extract all pages text
        const pageTexts = [];
        for (let i = 1; i <= numPages; i++) {
            const page = await pdf.getPage(i);
            const content = await page.getTextContent();

            const lines = {};
            content.items.forEach((item) => {
                const y = Math.round(item.transform[5]);
                if (!lines[y]) lines[y] = [];
                lines[y].push({ text: item.str, x: item.transform[4] });
            });

            const sortedYKeys = Object.keys(lines)
                .map(Number)
                .sort((a, b) => b - a);

            const pageLines = [];
            for (const y of sortedYKeys) {
                const lineItems = lines[y].sort((a, b) => a.x - b.x);
                const lineText = lineItems.map((item) => item.text).join(' ');
                if (lineText.trim()) {
                    pageLines.push(lineText.trim());
                }
            }

            pageTexts.push(pageLines.join('\n'));

            loadingText.textContent = `Đang trích xuất (${i}/${numPages} trang)...`;
            setProgress(30 + Math.round((i / numPages) * 55));
        }

        const cleanedPages = cleanPdfPages(pageTexts);

        // If PDF has outline, use it for chapters
        if (outline && outline.length > 0) {
            return await buildChaptersFromOutline(pdf, outline, cleanedPages);
        }

        // Fallback: group pages (every 10 pages or treat each page as a section)
        const result = [];
        const pagesPerChapter = numPages <= 20 ? 1 : Math.ceil(numPages / Math.ceil(numPages / 10));

        for (let i = 0; i < numPages; i += pagesPerChapter) {
            const end = Math.min(i + pagesPerChapter, numPages);
            const chapterPages = cleanedPages.slice(i, end);
            const content = cleanChapterText(chapterPages.join('\n\n'));

            if (content) {
                const startPage = i + 1;
                const endPage = end;
                const title =
                    startPage === endPage
                        ? 'Trang ' + startPage
                        : 'Trang ' + startPage + ' – ' + endPage;

                result.push({
                    id: 'pdf-' + i,
                    title: title,
                    content: content,
                    visible: true,
                });
            }
        }

        return result;
    }

    /**
     * Build chapters from PDF outline/bookmarks
     */
    async function buildChaptersFromOutline(pdf, outline, pageTexts) {
        // Get page numbers for each outline item
        const chapterDefs = [];

        for (const item of outline) {
            let pageNum = 0;
            try {
                if (item.dest) {
                    let dest = item.dest;
                    if (typeof dest === 'string') {
                        dest = await pdf.getDestination(dest);
                    }
                    if (dest && dest[0]) {
                        const pageIndex = await pdf.getPageIndex(dest[0]);
                        pageNum = pageIndex;
                    }
                }
            } catch (e) {
                // ignore
            }
            chapterDefs.push({ title: item.title, startPage: pageNum });
        }

        // Sort by page number
        chapterDefs.sort((a, b) => a.startPage - b.startPage);

        // Build chapters with page ranges
        const result = [];
        for (let i = 0; i < chapterDefs.length; i++) {
            const start = chapterDefs[i].startPage;
            const end = i + 1 < chapterDefs.length ? chapterDefs[i + 1].startPage : pageTexts.length;
            const content = cleanChapterText(pageTexts.slice(start, end).join('\n\n'));

            if (content) {
                result.push({
                    id: 'pdf-ch-' + i,
                    title: chapterDefs[i].title || 'Phần ' + (i + 1),
                    content: content,
                    visible: true,
                });
            }
        }

        return result;
    }

    // =========================================
    // Display
    // =========================================
    function showReader() {
        uploadSection.style.display = 'none';
        readerSection.style.display = 'block';
        headerActions.style.display = 'flex';
        btnToggleSidebar.style.display = 'flex';
        window.scrollTo(0, 0);
    }

    function showUpload() {
        stopTtsPlayback();
        readerSection.style.display = 'none';
        uploadSection.style.display = 'flex';
        headerActions.style.display = 'none';
        btnToggleSidebar.style.display = 'none';
        closeSidebar();
        readerContent.innerHTML = '';
        chapterList.innerHTML = '';
        chapters = [];
        activeChapterIndex = 0;
        currentFileMeta = null;
        fileInput.value = '';
        async function tryAutoOpenBookFromUrl() {
        renderSavedBooksShelf();
        try {
            const params = new URLSearchParams(window.location.search || '');
            const targetId = params.get('book');
            if (!targetId) return;
            const books = await loadBooksFromShelf();
            const match = books.find((b) => b && b.id === targetId);
            if (match) {
                await openSavedBook(match);
            }
        } catch (e) {}
    }

    tryAutoOpenBookFromUrl();
    }

    // =========================================
    // Loading
    // =========================================
    function showLoading(msg) {
        loadingText.textContent = msg || 'Đang xử lý...';
        progressFill.style.width = '0%';
        loadingOverlay.style.display = 'flex';
    }

    function hideLoading() {
        loadingOverlay.style.display = 'none';
    }

    function setProgress(percent) {
        progressFill.style.width = Math.min(100, percent) + '%';
    }

    // =========================================
    // Font Size
    // =========================================
    function updateFontSize(delta) {
        currentFontSize = Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, currentFontSize + delta));
        document.documentElement.style.setProperty('--reader-font-size', currentFontSize + 'px');
        fontSizeDisplay.textContent = currentFontSize + 'px';
        localStorage.setItem('plainreader-fontsize', currentFontSize);
    }

    function initFontSize() {
        const saved = localStorage.getItem('plainreader-fontsize');
        if (saved) {
            currentFontSize = parseInt(saved, 10);
            document.documentElement.style.setProperty('--reader-font-size', currentFontSize + 'px');
            fontSizeDisplay.textContent = currentFontSize + 'px';
        }
    }

    initFontSize();

    // =========================================
    // Smart Text Cleaner (PDF & EPUB)
    // =========================================
    function cleanChapterText(raw) {
        if (!raw) return '';
        let txt = String(raw)
            .replace(/\r\n/g, '\n')
            .replace(/\u00AD/g, '')
            .replace(/([A-Za-zÀ-ỹ])-\n([a-zà-ỹ])/g, '$1$2')
            .replace(/[ \t]+\n/g, '\n')
            .replace(/\n{3,}/g, '\n\n');

        const paras = txt.split(/\n{2,}/);
        const cleanedParas = [];

        for (const para of paras) {
            const lines = para
                .split('\n')
                .map((l) => l.replace(/[ \t]{2,}/g, ' ').trim())
                .filter(Boolean);
            if (!lines.length) continue;

            let merged = lines[0];
            for (let i = 1; i < lines.length; i++) {
                const prevEnd = merged.slice(-1);
                const nextLine = lines[i];
                const isBullet = /^([-•*▪‣]|\d+[.)])\s+/.test(nextLine);
                const endsSentence = /[.!?:…"'”»)]$/.test(prevEnd);
                if (!endsSentence && !isBullet) {
                    merged += ' ' + nextLine;
                } else {
                    merged += '\n' + nextLine;
                }
            }
            if (merged.trim()) cleanedParas.push(merged.trim());
        }

        return cleanedParas.join('\n\n').trim();
    }

    function isStandalonePageNumber(line) {
        const s = (line || '').trim();
        if (!s) return true;
        if (/^[-–—\[\]()\s]*\d{1,4}[-–—\[\]()\s]*$/.test(s)) return true;
        if (/^(trang|page|p\.)\s*\d+(\s*\/\s*\d+)?$/i.test(s)) return true;
        return false;
    }

    function cleanPdfPages(pageTexts) {
        if (!Array.isArray(pageTexts) || pageTexts.length === 0) return [];
        const splitPages = pageTexts.map((p) =>
            String(p || '')
                .split('\n')
                .map((l) => l.trim())
                .filter((l) => l && !isStandalonePageNumber(l))
        );

        const freq = new Map();
        const minRepeat = Math.max(3, Math.floor(splitPages.length * 0.25));

        if (splitPages.length >= 4) {
            splitPages.forEach((lines) => {
                const candidates = new Set();
                lines.slice(0, 2).forEach((l) => {
                    if (l.length <= 75) candidates.add(l.replace(/\d+/g, '#').toLowerCase());
                });
                lines.slice(-2).forEach((l) => {
                    if (l.length <= 75) candidates.add(l.replace(/\d+/g, '#').toLowerCase());
                });
                candidates.forEach((key) => freq.set(key, (freq.get(key) || 0) + 1));
            });
        }

        return splitPages.map((lines) => {
            const kept = lines.filter((line, idx) => {
                const isEdge = idx < 2 || idx >= lines.length - 2;
                if (!isEdge || line.length > 75) return true;
                const key = line.replace(/\d+/g, '#').toLowerCase();
                return (freq.get(key) || 0) < minRepeat;
            });
            return kept.join('\n').trim();
        });
    }

    // =========================================
    // IndexedDB Offline Book Shelf
    // =========================================
    function openBooksDb() {
        return new Promise((resolve, reject) => {
            if (typeof indexedDB === 'undefined') {
                reject(new Error('IndexedDB unsupported'));
                return;
            }
            const req = indexedDB.open(BOOKS_DB_NAME, 1);
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(BOOKS_STORE_NAME)) {
                    db.createObjectStore(BOOKS_STORE_NAME, { keyPath: 'id' });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('IndexedDB open error'));
        });
    }

    async function saveBookToShelf(bookRecord) {
        try {
            const db = await openBooksDb();
            await new Promise((resolve, reject) => {
                const tx = db.transaction(BOOKS_STORE_NAME, 'readwrite');
                const store = tx.objectStore(BOOKS_STORE_NAME);
                const cleanChapters = (bookRecord.chapters || []).map((c) => ({
                    id: c.id,
                    title: c.title,
                    content: c.content,
                    visible: c.visible !== false
                }));
                store.put({
                    id: bookRecord.id,
                    title: bookRecord.title,
                    fileName: bookRecord.fileName,
                    format: bookRecord.format,
                    chapters: cleanChapters,
                    addedAt: bookRecord.addedAt || Date.now(),
                    lastOpenedAt: Date.now()
                });
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
            db.close();
        } catch (e) {}
    }

    async function loadBooksFromShelf() {
        try {
            const db = await openBooksDb();
            const items = await new Promise((resolve, reject) => {
                const tx = db.transaction(BOOKS_STORE_NAME, 'readonly');
                const req = tx.objectStore(BOOKS_STORE_NAME).getAll();
                req.onsuccess = () => resolve(req.result || []);
                req.onerror = () => reject(req.error);
            });
            db.close();
            return items.sort((a, b) => (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0));
        } catch (e) {
            return [];
        }
    }

    async function deleteBookFromShelf(bookId) {
        try {
            const db = await openBooksDb();
            await new Promise((resolve, reject) => {
                const tx = db.transaction(BOOKS_STORE_NAME, 'readwrite');
                tx.objectStore(BOOKS_STORE_NAME).delete(bookId);
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
            db.close();
        } catch (e) {}
    }

    async function openSavedBook(book) {
        if (!book || !Array.isArray(book.chapters)) return;
        chapters = book.chapters.map((c) => ({
            id: c.id,
            title: c.title,
            content: c.content,
            visible: c.visible !== false
        }));
        currentFileMeta = {
            id: book.id,
            title: book.title,
            format: book.format || 'EPUB'
        };
        fileNameEl.textContent = book.fileName || (book.title + '.' + String(currentFileMeta.format).toLowerCase());

        const savedRec = getCurrentBookRecord();
        if (savedRec && typeof savedRec.chapterIndex === 'number' && chapters[savedRec.chapterIndex]) {
            activeChapterIndex = savedRec.chapterIndex;
        } else {
            activeChapterIndex = 0;
        }

        await saveBookToShelf(book);
        renderChapterList('');
        renderReaderContent();
        updateSidebarToggleIndicator();
        showReader();
        restoreSavedReadingPosition();
    }

    async function renderSavedBooksShelf() {
        if (!savedBooksShelf) return;
        const books = await loadBooksFromShelf();
        if (!books.length) {
            savedBooksShelf.style.display = 'none';
            savedBooksShelf.innerHTML = '';
            return;
        }
        const progressMap = loadReaderProgressMap();
        savedBooksShelf.style.display = 'block';
        savedBooksShelf.innerHTML = '';

        const header = document.createElement('div');
        header.className = 'saved-books-header';
        header.innerHTML =
            '<h3>📚 Kệ sách đã lưu trên máy (' + books.length + ')</h3>' +
            '<span class="saved-books-hint">Mở lại ngay không cần tải lại file</span>';

        const grid = document.createElement('div');
        grid.className = 'saved-books-grid';

        books.forEach((book) => {
            const prog = progressMap[book.id] || {};
            const pct = Math.min(100, Math.max(0, Number(prog.percent) || 0));
            const chInfo = prog.chapterTitle
                ? prog.chapterTitle
                : (book.chapters ? book.chapters.length + ' chương' : '');

            const card = document.createElement('div');
            card.className = 'saved-book-card';

            const top = document.createElement('div');
            top.className = 'saved-book-top';
            const titleEl = document.createElement('div');
            titleEl.className = 'saved-book-title';
            titleEl.textContent = book.title || book.fileName || 'Sách không tên';
            const badgeEl = document.createElement('span');
            badgeEl.className = 'saved-book-badge';
            badgeEl.textContent = book.format || 'BOOK';
            top.appendChild(titleEl);
            top.appendChild(badgeEl);

            const metaEl = document.createElement('div');
            metaEl.className = 'saved-book-meta';
            metaEl.textContent = `${pct}% đã đọc` + (chInfo ? ` • ${chInfo}` : '');

            const progTrack = document.createElement('div');
            progTrack.className = 'saved-book-progress';
            const progFill = document.createElement('div');
            progFill.className = 'saved-book-progress-fill';
            progFill.style.width = pct + '%';
            progTrack.appendChild(progFill);

            const actions = document.createElement('div');
            actions.className = 'saved-book-actions';

            const btnOpen = document.createElement('button');
            btnOpen.type = 'button';
            btnOpen.className = 'tts-btn primary';
            btnOpen.textContent = pct > 2 ? '▶ Đọc tiếp' : '📖 Mở đọc';
            btnOpen.addEventListener('click', () => openSavedBook(book));

            const btnDel = document.createElement('button');
            btnDel.type = 'button';
            btnDel.className = 'tts-btn saved-book-del';
            btnDel.title = 'Xóa khỏi kệ trên máy';
            btnDel.textContent = '🗑';
            btnDel.addEventListener('click', async () => {
                await deleteBookFromShelf(book.id);
                async function tryAutoOpenBookFromUrl() {
        renderSavedBooksShelf();
        try {
            const params = new URLSearchParams(window.location.search || '');
            const targetId = params.get('book');
            if (!targetId) return;
            const books = await loadBooksFromShelf();
            const match = books.find((b) => b && b.id === targetId);
            if (match) {
                await openSavedBook(match);
            }
        } catch (e) {}
    }

    tryAutoOpenBookFromUrl();
            });

            actions.appendChild(btnOpen);
            actions.appendChild(btnDel);

            card.appendChild(top);
            card.appendChild(metaEl);
            card.appendChild(progTrack);
            card.appendChild(actions);
            grid.appendChild(card);
        });

        savedBooksShelf.appendChild(header);
        savedBooksShelf.appendChild(grid);
    }

    // =========================================
    // Scroll to top & Synced Reading Progress
    // =========================================
    function loadReaderProgressMap() {
        try {
            const raw = localStorage.getItem(STORAGE_READER_PROGRESS);
            return raw ? JSON.parse(raw) : {};
        } catch (e) { return {}; }
    }

    function saveReaderProgressMap(map, sync = true) {
        try {
            localStorage.setItem(STORAGE_READER_PROGRESS, JSON.stringify(map));
            if (sync && window.PlainSync && typeof window.PlainSync.triggerAutoSync === 'function') {
                window.PlainSync.triggerAutoSync();
            }
        } catch (e) {}
    }

    function getCurrentBookRecord() {
        if (!currentFileMeta) return null;
        const map = loadReaderProgressMap();
        return map[currentFileMeta.id] || null;
    }

    function computeScrollFractionInView() {
        const docEl = document.documentElement;
        const maxScroll = Math.max(1, docEl.scrollHeight - window.innerHeight);
        return Math.min(1, Math.max(0, window.scrollY / maxScroll));
    }

    function computeBookPercent() {
        const frac = computeScrollFractionInView();
        if (viewMode !== 'single' || chapters.length <= 1) {
            return Math.min(100, Math.max(0, Math.round(frac * 100)));
        }
        const totalChars = chapters.reduce((acc, c) => acc + (c.visible ? (c.content || '').length : 0), 0);
        if (totalChars <= 0) return 0;
        let beforeChars = 0;
        for (let i = 0; i < activeChapterIndex; i++) {
            if (chapters[i] && chapters[i].visible) {
                beforeChars += (chapters[i].content || '').length;
            }
        }
        const activeLen = (chapters[activeChapterIndex] && chapters[activeChapterIndex].visible)
            ? (chapters[activeChapterIndex].content || '').length
            : 0;
        return Math.min(100, Math.max(0, Math.round(((beforeChars + activeLen * frac) / totalChars) * 100)));
    }

    function getCurrentVisibleChapterTitle() {
        if (viewMode === 'single' && chapters[activeChapterIndex]) {
            return chapters[activeChapterIndex].title || '';
        }
        const blocks = readerContent.querySelectorAll('.chapter-block');
        let current = '';
        for (const blk of blocks) {
            const rect = blk.getBoundingClientRect();
            if (rect.top <= 160) {
                current = blk.querySelector('.chapter-block-title')?.textContent || current;
            }
        }
        return current;
    }

    function detectCurrentParagraphIndex() {
        if (!ttsParagraphs.length) return 0;
        if (ttsActive && ttsParagraphs[ttsIndex]) {
            return parseInt(ttsParagraphs[ttsIndex].dataset.paraIdx || '0', 10) || 0;
        }
        const found = ttsParagraphs.find((p) => p.getBoundingClientRect().bottom > 90);
        return found ? (parseInt(found.dataset.paraIdx || '0', 10) || 0) : 0;
    }

    function persistCurrentReadingProgress(force = false, explicitParaIdx = null) {
        if (!currentFileMeta || readerSection.style.display === 'none') return;
        const now = Date.now();
        if (!force && now - ttsLastSavedAt < 2500) return;
        ttsLastSavedAt = now;

        const pct = computeBookPercent();
        const badge = document.getElementById('readPercentBadge');
        if (badge) badge.textContent = pct + '%';

        const chObj = viewMode === 'single' ? chapters[activeChapterIndex] : null;
        const paraIdx = explicitParaIdx !== null ? explicitParaIdx : detectCurrentParagraphIndex();

        const map = loadReaderProgressMap();
        const existing = map[currentFileMeta.id] || {};
        map[currentFileMeta.id] = {
            ...existing,
            id: currentFileMeta.id,
            title: currentFileMeta.title,
            format: currentFileMeta.format,
            percent: pct,
            chapterIndex: viewMode === 'single' ? activeChapterIndex : (existing.chapterIndex ?? 0),
            chapterId: chObj ? chObj.id : (existing.chapterId || ''),
            chapterTitle: getCurrentVisibleChapterTitle() || existing.chapterTitle || '',
            paragraphIndex: paraIdx,
            highlights: Array.isArray(existing.highlights) ? existing.highlights : [],
            updatedAt: now
        };
        saveReaderProgressMap(map, true);
    }

    function restoreSavedReadingPosition() {
        const rec = getCurrentBookRecord();
        if (!rec) return;
        const badge = document.getElementById('readPercentBadge');
        if (badge && rec.percent) badge.textContent = rec.percent + '%';

        setTimeout(() => {
            if (typeof rec.paragraphIndex === 'number' && rec.paragraphIndex > 0) {
                const targetPara = readerContent.querySelector(
                    `.reader-paragraph[data-para-idx="${rec.paragraphIndex}"]`
                );
                if (targetPara) {
                    targetPara.classList.add('reader-resume-mark');
                    targetPara.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    return;
                }
            }
            if (viewMode === 'all' && rec.percent && rec.percent > 2) {
                const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
                window.scrollTo({ top: Math.round((rec.percent / 100) * maxScroll), behavior: 'smooth' });
            }
        }, 250);
    }

    function renderReaderHighlightsDrawer() {
        const drawer = document.getElementById('readerHighlightsDrawer');
        const countEl = document.getElementById('readerHighlightsCount');
        const rec = getCurrentBookRecord();
        const list = (rec && Array.isArray(rec.highlights)) ? rec.highlights : [];
        if (countEl) countEl.textContent = list.length;
        if (!drawer) return;
        if (list.length === 0) {
            drawer.innerHTML = '<div style="font-size:0.84rem;color:var(--text-secondary);">Chưa có highlight nào. Bôi đen đoạn chữ bất kỳ rồi bấm "✨ Lưu Highlight" để lưu và đồng bộ lên Kho Ghi Chú!</div>';
            return;
        }
        drawer.innerHTML = list.map((hl, idx) => `
            <div class="reader-highlight-item">
                <div>
                    <div style="font-size:0.72rem;color:#fdcb6e;margin-bottom:3px;">${hl.chapterTitle || 'Trích dẫn'}</div>
                    <div>${hl.text.replace(/</g, '&lt;')}</div>
                </div>
                <button type="button" class="tts-btn" data-del-hl="${idx}" title="Xóa highlight">✕</button>
            </div>
        `).join('');
        drawer.querySelectorAll('[data-del-hl]').forEach(btn => {
            btn.addEventListener('click', () => {
                const idx = parseInt(btn.dataset.delHl, 10);
                const map = loadReaderProgressMap();
                if (currentFileMeta && map[currentFileMeta.id] && Array.isArray(map[currentFileMeta.id].highlights)) {
                    map[currentFileMeta.id].highlights.splice(idx, 1);
                    saveReaderProgressMap(map, true);
                    renderReaderHighlightsDrawer();
                }
            });
        });
    }

    function saveSelectionAsHighlight() {
        if (!currentFileMeta) return;
        const sel = window.getSelection ? window.getSelection() : null;
        const text = (sel ? sel.toString() : '').trim();
        if (!text || text.length < 3) {
            alert('Hãy bôi đen (chọn) một đoạn văn bản trước khi bấm "✨ Lưu Highlight".');
            return;
        }
        let chapterTitle = getCurrentVisibleChapterTitle();
        if (sel && sel.anchorNode && sel.anchorNode.parentElement) {
            const p = sel.anchorNode.parentElement.closest('.reader-paragraph');
            if (p) {
                p.classList.add('reader-highlighted');
                chapterTitle = p.dataset.chapterTitle || chapterTitle;
            }
        }
        const map = loadReaderProgressMap();
        const rec = map[currentFileMeta.id] || {
            id: currentFileMeta.id,
            title: currentFileMeta.title,
            format: currentFileMeta.format,
            percent: computeBookPercent(),
            highlights: []
        };
        if (!Array.isArray(rec.highlights)) rec.highlights = [];
        rec.highlights.unshift({ text: text.slice(0, 600), chapterTitle, createdAt: Date.now() });
        rec.updatedAt = Date.now();
        map[currentFileMeta.id] = rec;
        saveReaderProgressMap(map, true);
        renderReaderHighlightsDrawer();
        if (sel && sel.removeAllRanges) sel.removeAllRanges();
    }

    // =========================================
    // Text-to-Speech (AI Neural + Browser Fallback)
    // =========================================
    const btnTtsToggle = document.getElementById('btnTtsToggle');
    const btnTtsStop = document.getElementById('btnTtsStop');
    const ttsSpeedSelect = document.getElementById('ttsSpeedSelect');
    const ttsVoiceSelect = document.getElementById('ttsVoiceSelect');

    function initTtsPrefs() {
        try {
            const savedVoice = localStorage.getItem(STORAGE_TTS_VOICE);
            const savedSpeed = localStorage.getItem(STORAGE_TTS_SPEED);
            if (ttsVoiceSelect && savedVoice) {
                const exists = Array.from(ttsVoiceSelect.options).some((o) => o.value === savedVoice);
                if (exists) ttsVoiceSelect.value = savedVoice;
            }
            if (ttsSpeedSelect && savedSpeed) {
                const exists = Array.from(ttsSpeedSelect.options).some((o) => o.value === savedSpeed);
                if (exists) ttsSpeedSelect.value = savedSpeed;
            }
        } catch (e) {}
    }

    function setTtsStatus(label, isBusy = false) {
        if (!ttsEngineStatus) return;
        ttsEngineStatus.textContent = label;
        ttsEngineStatus.classList.toggle('is-busy', Boolean(isBusy));
    }

    function unlockIosAudio() {
        if (!readerAudio || iosAudioUnlocked) return;
        try {
            const silentWav = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
            readerAudio.src = silentWav;
            const p = readerAudio.play();
            if (p && typeof p.then === 'function') {
                p.then(() => {
                    readerAudio.pause();
                    iosAudioUnlocked = true;
                }).catch(() => {});
            } else {
                iosAudioUnlocked = true;
            }
        } catch (e) {}
    }

    function cacheTtsAudio(key, entry) {
        if (ttsAudioCache.size >= 24) {
            const firstKey = ttsAudioCache.keys().next().value;
            const old = ttsAudioCache.get(firstKey);
            if (old && old.url) {
                try { URL.revokeObjectURL(old.url); } catch (e) {}
            }
            ttsAudioCache.delete(firstKey);
        }
        ttsAudioCache.set(key, entry);
    }

    async function fetchAiTtsAudio(text, voice, rate, signal) {
        const cleanText = String(text || '').trim().slice(0, 2400);
        if (!cleanText) throw new Error('EMPTY_TEXT');
        const cacheKey = `${voice}|${rate}|${cleanText}`;
        if (ttsAudioCache.has(cacheKey)) {
            return ttsAudioCache.get(cacheKey);
        }
        const pin = (localStorage.getItem(STORAGE_SYNC_PIN) || '').trim();
        if (!pin) {
            throw new Error('NO_PIN');
        }
        const res = await fetch(TTS_ENDPOINT, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Sync-Pin': pin
            },
            body: JSON.stringify({ text: cleanText, voice, rate }),
            signal
        });
        if (!res.ok) {
            throw new Error('HTTP_' + res.status);
        }
        const engine = res.headers.get('X-TTS-Engine') || 'edge';
        const blob = await res.blob();
        if (!blob || blob.size < 100) {
            throw new Error('EMPTY_AUDIO');
        }
        const url = URL.createObjectURL(blob);
        const entry = { url, engine };
        cacheTtsAudio(cacheKey, entry);
        return entry;
    }

    function prefetchAheadTts(startIdx, voice, rate) {
        if (!voice || voice === 'browser') return;
        const pin = (localStorage.getItem(STORAGE_SYNC_PIN) || '').trim();
        if (!pin) return;
        [startIdx + 1, startIdx + 2].forEach((idx) => {
            const para = ttsParagraphs[idx];
            if (!para) return;
            const text = para.textContent.trim().slice(0, 2400);
            if (!text) return;
            const cacheKey = `${voice}|${rate}|${text}`;
            if (!ttsAudioCache.has(cacheKey)) {
                fetchAiTtsAudio(text, voice, rate).catch(() => {});
            }
        });
    }

    function updateMediaSession(p) {
        if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
        try {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: currentFileMeta?.title || 'PlainReader',
                artist: p?.dataset?.chapterTitle || 'Sách đang đọc',
                album: 'PlainReader AI'
            });
            navigator.mediaSession.playbackState = ttsActive ? 'playing' : 'paused';
            navigator.mediaSession.setActionHandler('play', () => {
                if (!ttsActive && ttsParagraphs.length > 0) {
                    ttsActive = true;
                    if (btnTtsToggle) btnTtsToggle.textContent = '⏸ Tạm dừng';
                    if (btnTtsStop) btnTtsStop.style.display = 'inline-flex';
                    speakCurrentParagraph();
                }
            });
            navigator.mediaSession.setActionHandler('pause', () => stopTtsPlayback());
            navigator.mediaSession.setActionHandler('stop', () => stopTtsPlayback());
            navigator.mediaSession.setActionHandler('previoustrack', () => {
                if (ttsIndex > 0) {
                    ttsIndex--;
                    speakCurrentParagraph();
                }
            });
            navigator.mediaSession.setActionHandler('nexttrack', () => {
                if (ttsIndex + 1 < ttsParagraphs.length) {
                    ttsIndex++;
                    speakCurrentParagraph();
                }
            });
        } catch (e) {}
    }

    function clearTtsHighlight() {
        ttsParagraphs.forEach((p) => {
            p.classList.remove('tts-speaking');
            p.classList.remove('tts-loading');
        });
    }

    function stopTtsPlayback() {
        ttsActive = false;
        ttsRunId++;
        if (ttsAbortCtrl) {
            try { ttsAbortCtrl.abort(); } catch (e) {}
            ttsAbortCtrl = null;
        }
        if (readerAudio) {
            readerAudio.onended = null;
            readerAudio.onerror = null;
            try { readerAudio.pause(); } catch (e) {}
        }
        if (ttsSupported) {
            try { window.speechSynthesis.cancel(); } catch (e) {}
        }
        clearTtsHighlight();
        setTtsStatus('AI TTS');
        if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
            try { navigator.mediaSession.playbackState = 'none'; } catch (e) {}
        }
        if (btnTtsToggle) btnTtsToggle.textContent = '🎧 Nghe AI';
        if (btnTtsStop) btnTtsStop.style.display = 'none';
    }

    function advanceTtsParagraph() {
        if (!ttsActive) return;
        ttsIndex++;
        if (ttsIndex >= ttsParagraphs.length) {
            if (viewMode === 'single') {
                const nextCh = findAdjacentVisibleChapter(activeChapterIndex, 1);
                if (nextCh >= 0) {
                    goToChapter(nextCh, { autoPlayFromStart: true, keepPlaying: true, forcePlay: true });
                    return;
                }
            }
            stopTtsPlayback();
            return;
        }
        speakCurrentParagraph();
    }

    function speakWithBrowserSpeech(p, rate, reasonLabel) {
        if (!ttsSupported) {
            alert('Trình duyệt không hỗ trợ đọc tự động.');
            stopTtsPlayback();
            return;
        }
        window.speechSynthesis.cancel();
        p.classList.remove('tts-loading');
        p.classList.add('tts-speaking');
        setTtsStatus(reasonLabel || 'Giọng máy OS');

        const utter = new SpeechSynthesisUtterance(p.textContent);
        utter.rate = rate;
        utter.lang = 'vi-VN';
        const voices = window.speechSynthesis.getVoices();
        const viVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('vi'));
        if (viVoice) {
            utter.voice = viVoice;
            utter.lang = viVoice.lang;
        }
        const myRun = ttsRunId;
        utter.onend = () => {
            if (!ttsActive || myRun !== ttsRunId) return;
            advanceTtsParagraph();
        };
        utter.onerror = () => {
            if (ttsActive && myRun === ttsRunId) stopTtsPlayback();
        };
        window.speechSynthesis.speak(utter);
    }

    async function speakCurrentParagraph() {
        if (!ttsActive) return;
        if (ttsIndex >= ttsParagraphs.length) {
            advanceTtsParagraph();
            return;
        }

        const myRun = ++ttsRunId;
        if (ttsAbortCtrl) {
            try { ttsAbortCtrl.abort(); } catch (e) {}
        }
        if (readerAudio) {
            readerAudio.onended = null;
            readerAudio.onerror = null;
            try { readerAudio.pause(); } catch (e) {}
        }
        if (ttsSupported) {
            try { window.speechSynthesis.cancel(); } catch (e) {}
        }

        clearTtsHighlight();
        const p = ttsParagraphs[ttsIndex];
        const paraIdxNum = parseInt(p.dataset.paraIdx || '0', 10) || 0;
        p.classList.add('tts-loading');
        p.scrollIntoView({ behavior: 'smooth', block: 'center' });
        lastSpokenChapterKey = `${currentFileMeta?.id || ''}|${viewMode}|${activeChapterIndex}`;
        lastSpokenParaIndex = ttsIndex;
        persistCurrentReadingProgress(true, paraIdxNum);
        updateMediaSession(p);

        const voice = ttsVoiceSelect?.value || 'vi-VN-HoaiMyNeural';
        const rate = parseFloat(ttsSpeedSelect?.value || '1') || 1;

        if (voice === 'browser' || !readerAudio) {
            speakWithBrowserSpeech(p, rate, 'Giọng máy OS');
            return;
        }

        setTtsStatus('Đang tải AI...', true);
        ttsAbortCtrl = new AbortController();

        try {
            const { url, engine } = await fetchAiTtsAudio(p.textContent, voice, rate, ttsAbortCtrl.signal);
            if (!ttsActive || myRun !== ttsRunId) return;

            p.classList.remove('tts-loading');
            p.classList.add('tts-speaking');
            setTtsStatus(engine === 'edge' ? 'Edge AI' : 'Google AI');

            readerAudio.src = url;
            readerAudio.playbackRate = engine === 'google' ? rate : 1.0;
            readerAudio.onended = () => {
                if (!ttsActive || myRun !== ttsRunId) return;
                advanceTtsParagraph();
            };
            readerAudio.onerror = () => {
                if (!ttsActive || myRun !== ttsRunId) return;
                speakWithBrowserSpeech(p, rate, 'Fallback OS');
            };

            await readerAudio.play();
            prefetchAheadTts(ttsIndex, voice, rate);
        } catch (err) {
            if (!ttsActive || myRun !== ttsRunId || err?.name === 'AbortError') return;
            const hint = err?.message === 'NO_PIN' ? 'Giọng máy (chưa nhập PIN)' : 'Giọng máy (offline)';
            speakWithBrowserSpeech(p, rate, hint);
        }
    }

    initTtsPrefs();

    if (ttsEngineStatus) {
        ttsEngineStatus.style.cursor = 'pointer';
        ttsEngineStatus.title = 'Nhấn để nhập hoặc đổi Sync PIN bật giọng đọc AI';
        const initialPin = (localStorage.getItem(STORAGE_SYNC_PIN) || '').trim();
        setTtsStatus(initialPin ? 'AI TTS' : 'Nhập PIN AI');
        ttsEngineStatus.addEventListener('click', async () => {
            const currentPin = (localStorage.getItem(STORAGE_SYNC_PIN) || '').trim();
            const entered = window.prompt(
                'Nhập Sync PIN PlainReader để kích hoạt giọng đọc AI & đồng bộ Cloudflare:',
                currentPin
            );
            if (entered === null) return;
            const clean = entered.trim();
            if (window.PlainSync && typeof window.PlainSync.setPin === 'function') {
                window.PlainSync.setPin(clean);
                if (clean && typeof window.PlainSync.pullFromCloud === 'function') {
                    await window.PlainSync.pullFromCloud(false);
                }
            } else {
                try {
                    if (clean) localStorage.setItem(STORAGE_SYNC_PIN, clean);
                    else localStorage.removeItem(STORAGE_SYNC_PIN);
                } catch (e) {}
            }
            setTtsStatus(clean ? 'AI TTS' : 'Nhập PIN AI');
            if (clean && ttsActive) {
                speakCurrentParagraph();
            }
        });
    }

    if (btnTtsToggle) {
        btnTtsToggle.addEventListener('click', () => {
            if (ttsActive) {
                stopTtsPlayback();
                return;
            }
            if (ttsParagraphs.length === 0) return;
            unlockIosAudio();
            ttsActive = true;
            const curKey = `${currentFileMeta?.id || ''}|${viewMode}|${activeChapterIndex}`;
            if (lastSpokenChapterKey === curKey && lastSpokenParaIndex >= 0 && lastSpokenParaIndex < ttsParagraphs.length) {
                ttsIndex = lastSpokenParaIndex;
            } else {
                const firstVisible = ttsParagraphs.findIndex((p) => p.getBoundingClientRect().bottom > 80);
                ttsIndex = firstVisible >= 0 ? firstVisible : 0;
            }
            btnTtsToggle.textContent = '⏸ Tạm dừng';
            if (btnTtsStop) btnTtsStop.style.display = 'inline-flex';
            speakCurrentParagraph();
        });
    }

    if (btnTtsStop) {
        btnTtsStop.addEventListener('click', () => {
            lastSpokenParaIndex = -1;
            stopTtsPlayback();
        });
    }

    if (ttsSpeedSelect) {
        ttsSpeedSelect.addEventListener('change', () => {
            try { localStorage.setItem(STORAGE_TTS_SPEED, ttsSpeedSelect.value); } catch (e) {}
            if (ttsActive) speakCurrentParagraph();
        });
    }

    if (ttsVoiceSelect) {
        ttsVoiceSelect.addEventListener('change', () => {
            try { localStorage.setItem(STORAGE_TTS_VOICE, ttsVoiceSelect.value); } catch (e) {}
            if (ttsActive) speakCurrentParagraph();
        });
    }

    if (btnToggleViewMode) {
        btnToggleViewMode.addEventListener('click', () => {
            const wasPlaying = ttsActive;
            if (ttsActive) stopTtsPlayback();
            viewMode = viewMode === 'single' ? 'all' : 'single';
            try { localStorage.setItem('plainreader-viewmode', viewMode); } catch (e) {}
            renderChapterList(chapterSearch.value);
            renderReaderContent();
            if (viewMode === 'all' && chapters[activeChapterIndex]) {
                setTimeout(() => {
                    const blk = document.getElementById('chapter-' + chapters[activeChapterIndex].id);
                    if (blk) blk.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 80);
            } else {
                window.scrollTo({ top: 0, behavior: 'smooth' });
            }
            if (wasPlaying) {
                setTimeout(() => btnTtsToggle?.click(), 120);
            }
        });
    }

    document.getElementById('btnHighlightSelection')?.addEventListener('click', saveSelectionAsHighlight);
    document.getElementById('btnOpenReaderHighlights')?.addEventListener('click', () => {
        const drawer = document.getElementById('readerHighlightsDrawer');
        if (!drawer) return;
        const showing = drawer.style.display !== 'none';
        drawer.style.display = showing ? 'none' : 'flex';
        if (!showing) renderReaderHighlightsDrawer();
    });

    if (window.PlainSync && typeof window.PlainSync.init === 'function') {
        window.PlainSync.init(() => {
            renderReaderHighlightsDrawer();
            async function tryAutoOpenBookFromUrl() {
        renderSavedBooksShelf();
        try {
            const params = new URLSearchParams(window.location.search || '');
            const targetId = params.get('book');
            if (!targetId) return;
            const books = await loadBooksFromShelf();
            const match = books.find((b) => b && b.id === targetId);
            if (match) {
                await openSavedBook(match);
            }
        } catch (e) {}
    }

    tryAutoOpenBookFromUrl();
        });
    }

    window.addEventListener('scroll', () => {
        if (window.scrollY > 600) {
            scrollTopBtn.style.display = 'flex';
        } else {
            scrollTopBtn.style.display = 'none';
        }
        persistCurrentReadingProgress(false);
    });

    window.addEventListener('beforeunload', () => {
        stopTtsPlayback();
        persistCurrentReadingProgress(true);
    });

    scrollTopBtn.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // =========================================
    // Event Listeners
    // =========================================
    btnFontDecrease.addEventListener('click', () => updateFontSize(-2));
    btnFontIncrease.addEventListener('click', () => updateFontSize(2));
    btnThemeToggle.addEventListener('click', toggleTheme);
    btnNewFile.addEventListener('click', showUpload);

    // Keyboard shortcut: Escape to close sidebar
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && sidebar.classList.contains('open')) {
            closeSidebar();
        }
    });

    async function tryAutoOpenBookFromUrl() {
        renderSavedBooksShelf();
        try {
            const params = new URLSearchParams(window.location.search || '');
            const targetId = params.get('book');
            if (!targetId) return;
            const books = await loadBooksFromShelf();
            const match = books.find((b) => b && b.id === targetId);
            if (match) {
                await openSavedBook(match);
            }
        } catch (e) {}
    }

    tryAutoOpenBookFromUrl();

    // =========================================
    // Utility
    // =========================================
    function sleep(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }
})();



