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
    const cloudUploadBanner = document.getElementById('cloudUploadBanner');
    const bookEditDialog = document.getElementById('bookEditDialog');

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

    // IndexedDB & Cloud R2 Shelf Constants
    const BOOKS_DB_NAME = 'PlainReaderBooksDB';
    const BOOKS_STORE_NAME = 'books';
    const BOOKS_API_BASE = 'https://plainreader-sync.dinoleeht2m.workers.dev/books';
    const AI_BOOK_ENDPOINT = 'https://plainreader-sync.dinoleeht2m.workers.dev/ai/book';
    let cloudBooksCatalog = [];
    let cloudTotalBytes = 0;
    let cloudMaxBytes = 9 * 1024 * 1024 * 1024;
    let shelfSearchQuery = '';
    let shelfStatusFilter = 'all';
    let shelfTagFilter = '';
    let shelfSortBy = 'recent';
    let lastParsedBookMeta = null;
    let editingBookId = null;
    let cloudUploadTimer = null;
    let shelfBooksCache = [];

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
            lastParsedBookMeta = null;

            if (ext === 'epub') {
                chapters = await parseEpub(file);
            } else if (ext === 'pdf') {
                chapters = await parsePdf(file);
            }

            setProgress(90);
            loadingText.textContent = 'Đang hiển thị văn bản...';

            await sleep(200);

            const bookId = 'reader_' + file.name.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 64);
            const parsedTitle = (lastParsedBookMeta && lastParsedBookMeta.title)
                ? lastParsedBookMeta.title
                : file.name.replace(/\.[^.]+$/, '');
            const parsedAuthor = (lastParsedBookMeta && lastParsedBookMeta.author) || '';
            const parsedCover = (lastParsedBookMeta && lastParsedBookMeta.coverDataUrl) || '';

            const existingLocal = await getBookFromShelfById(bookId);
            const existingCloud = cloudBooksCatalog.find((b) => b && b.id === bookId);
            const mergedTags = (existingLocal && Array.isArray(existingLocal.tags) && existingLocal.tags.length)
                ? existingLocal.tags
                : ((existingCloud && Array.isArray(existingCloud.tags)) ? existingCloud.tags : []);
            const mergedStatus = (existingLocal && existingLocal.status)
                || (existingCloud && existingCloud.status)
                || 'unread';

            fileNameEl.textContent = file.name;
            currentFileMeta = {
                id: bookId,
                title: parsedTitle,
                author: parsedAuthor,
                format: ext.toUpperCase()
            };
            activeChapterIndex = 0;

            await saveBookToShelf({
                id: currentFileMeta.id,
                title: currentFileMeta.title,
                author: parsedAuthor || existingLocal?.author || existingCloud?.author || '',
                coverDataUrl: parsedCover || existingLocal?.coverDataUrl || existingCloud?.coverDataUrl || '',
                fileName: file.name,
                format: currentFileMeta.format,
                size: file.size || 0,
                chaptersCount: chapters.length,
                tags: mergedTags,
                status: mergedStatus,
                chapters: chapters,
                addedAt: existingLocal?.addedAt || existingCloud?.uploadedAt || Date.now(),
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

            uploadBookToCloudR2(bookId, file, {
                title: currentFileMeta.title,
                author: parsedAuthor || existingCloud?.author || '',
                fileName: file.name,
                format: currentFileMeta.format,
                chaptersCount: chapters.length,
                tags: mergedTags,
                status: mergedStatus,
                coverDataUrl: parsedCover || existingCloud?.coverDataUrl || ''
            });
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

                // Extract EPUB metadata (title, author, resized cover thumbnail)
                lastParsedBookMeta = await extractEpubMetadata(zip, opfDoc, manifest, opfDir);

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

    async function resizeImageToCoverDataUrl(blob) {
        try {
            const url = URL.createObjectURL(blob);
            try {
                const img = await new Promise((resolve, reject) => {
                    const im = new Image();
                    im.onload = () => resolve(im);
                    im.onerror = () => reject(new Error('Image load error'));
                    im.src = url;
                });
                const maxW = 160;
                const maxH = 220;
                const ratio = Math.min(maxW / Math.max(1, img.width), maxH / Math.max(1, img.height), 1);
                const w = Math.max(1, Math.round(img.width * ratio));
                const h = Math.max(1, Math.round(img.height * ratio));
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                if (!ctx) return '';
                ctx.drawImage(img, 0, 0, w, h);
                const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
                return dataUrl.length <= 35000 ? dataUrl : '';
            } finally {
                URL.revokeObjectURL(url);
            }
        } catch (e) {
            return '';
        }
    }

    async function extractEpubMetadata(zip, opfDoc, manifest, opfDir) {
        const meta = { title: '', author: '', coverDataUrl: '' };
        try {
            const titleEl = opfDoc.querySelector('metadata title, title');
            if (titleEl && titleEl.textContent) {
                meta.title = titleEl.textContent.trim().slice(0, 200);
            }
            const creatorEl = opfDoc.querySelector('metadata creator, creator');
            if (creatorEl && creatorEl.textContent) {
                meta.author = creatorEl.textContent.trim().slice(0, 140);
            }

            let coverHref = '';
            const coverMeta = opfDoc.querySelector('metadata meta[name="cover"], meta[name="cover"]');
            const coverId = coverMeta ? coverMeta.getAttribute('content') : '';
            if (coverId && manifest[coverId] && manifest[coverId].href) {
                coverHref = manifest[coverId].href;
            }
            if (!coverHref) {
                const items = opfDoc.querySelectorAll('manifest item');
                for (const item of items) {
                    const props = (item.getAttribute('properties') || '').toLowerCase();
                    if (props.includes('cover-image')) {
                        coverHref = item.getAttribute('href') || '';
                        break;
                    }
                }
            }
            if (!coverHref) {
                for (const [id, entry] of Object.entries(manifest)) {
                    if (entry && String(entry.mediaType || '').startsWith('image/') && /cover/i.test(id + ' ' + entry.href)) {
                        coverHref = entry.href;
                        break;
                    }
                }
            }

            if (coverHref) {
                const cleanHref = decodeURIComponent(coverHref.split('#')[0]);
                const zipEntry = zip.file(opfDir + cleanHref) || zip.file(cleanHref);
                if (zipEntry) {
                    const blob = await zipEntry.async('blob');
                    meta.coverDataUrl = await resizeImageToCoverDataUrl(blob);
                }
            }
        } catch (e) {}
        return meta;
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
    // IndexedDB & Cloudflare R2 Ebook Library Manager
    // =========================================
    function formatBytes(bytes) {
        const b = Number(bytes) || 0;
        if (b < 1024) return b + ' B';
        if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
        if (b < 1024 * 1024 * 1024) return (b / (1024 * 1024)).toFixed(2) + ' MB';
        return (b / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
    }

    function encodeMetaHeader(obj) {
        const bytes = new TextEncoder().encode(JSON.stringify(obj || {}));
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return btoa(bin);
    }

    function showCloudBanner(msg, isError = false, autoHideMs = 0) {
        if (!cloudUploadBanner) return;
        if (cloudUploadTimer) {
            clearTimeout(cloudUploadTimer);
            cloudUploadTimer = null;
        }
        if (!msg) {
            cloudUploadBanner.style.display = 'none';
            return;
        }
        cloudUploadBanner.textContent = msg;
        cloudUploadBanner.classList.toggle('is-error', Boolean(isError));
        cloudUploadBanner.style.display = 'block';
        if (autoHideMs > 0) {
            cloudUploadTimer = setTimeout(() => {
                cloudUploadBanner.style.display = 'none';
            }, autoHideMs);
        }
    }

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

    async function getBookFromShelfById(bookId) {
        try {
            const db = await openBooksDb();
            const item = await new Promise((resolve, reject) => {
                const tx = db.transaction(BOOKS_STORE_NAME, 'readonly');
                const req = tx.objectStore(BOOKS_STORE_NAME).get(bookId);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => reject(req.error);
            });
            db.close();
            return item;
        } catch (e) {
            return null;
        }
    }

    async function saveBookToShelf(bookRecord) {
        try {
            const existing = await getBookFromShelfById(bookRecord.id);
            const db = await openBooksDb();
            await new Promise((resolve, reject) => {
                const tx = db.transaction(BOOKS_STORE_NAME, 'readwrite');
                const store = tx.objectStore(BOOKS_STORE_NAME);
                const sourceChapters = Array.isArray(bookRecord.chapters) ? bookRecord.chapters : (existing?.chapters || []);
                const cleanChapters = sourceChapters.map((c) => ({
                    id: c.id,
                    title: c.title,
                    content: c.content,
                    visible: c.visible !== false
                }));
                store.put({
                    id: bookRecord.id,
                    title: bookRecord.title || existing?.title || 'Sách không tên',
                    author: bookRecord.author !== undefined ? bookRecord.author : (existing?.author || ''),
                    coverDataUrl: bookRecord.coverDataUrl || existing?.coverDataUrl || '',
                    fileName: bookRecord.fileName || existing?.fileName || '',
                    format: bookRecord.format || existing?.format || 'EPUB',
                    size: bookRecord.size !== undefined ? bookRecord.size : (existing?.size || 0),
                    chaptersCount: bookRecord.chaptersCount || cleanChapters.length || existing?.chaptersCount || 0,
                    tags: Array.isArray(bookRecord.tags) ? bookRecord.tags : (existing?.tags || []),
                    status: bookRecord.status || existing?.status || 'unread',
                    r2Key: bookRecord.r2Key || existing?.r2Key || '',
                    uploadedAt: bookRecord.uploadedAt || existing?.uploadedAt || existing?.addedAt || Date.now(),
                    chapters: cleanChapters,
                    addedAt: bookRecord.addedAt || existing?.addedAt || Date.now(),
                    lastOpenedAt: bookRecord.lastOpenedAt || Date.now()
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

    async function fetchCloudBooksCatalog(silent = true) {
        const pin = (localStorage.getItem(STORAGE_SYNC_PIN) || '').trim();
        if (!pin) {
            cloudBooksCatalog = [];
            cloudTotalBytes = 0;
            return [];
        }
        try {
            const res = await fetch(BOOKS_API_BASE + '?t=' + Date.now(), {
                headers: { 'X-Sync-Pin': pin }
            });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const data = await res.json();
            cloudBooksCatalog = Array.isArray(data.books) ? data.books : [];
            cloudTotalBytes = Number(data.totalBytes) || 0;
            cloudMaxBytes = Number(data.maxBytes) || (9 * 1024 * 1024 * 1024);
            renderSavedBooksShelf();
            return cloudBooksCatalog;
        } catch (err) {
            if (!silent) showCloudBanner('⚠️ Không tải được danh sách Cloud R2: ' + err.message, true, 5000);
            return cloudBooksCatalog;
        }
    }

    async function uploadBookToCloudR2(bookId, file, meta) {
        const pin = (localStorage.getItem(STORAGE_SYNC_PIN) || '').trim();
        if (!pin) {
            showCloudBanner('💡 Nhập Sync PIN để tự động lưu sách lên Cloudflare R2', false, 5000);
            return;
        }
        showCloudBanner(`☁️ Đang lưu "${meta.title}" (${formatBytes(file.size)}) lên Cloudflare R2...`);
        try {
            const res = await fetch(`${BOOKS_API_BASE}/${encodeURIComponent(bookId)}`, {
                method: 'PUT',
                headers: {
                    'X-Sync-Pin': pin,
                    'X-Book-Meta': encodeMetaHeader(meta)
                },
                body: file
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data.error || ('HTTP ' + res.status));
            }
            if (data.book) {
                const idx = cloudBooksCatalog.findIndex((b) => b.id === data.book.id);
                if (idx >= 0) cloudBooksCatalog[idx] = data.book;
                else cloudBooksCatalog.unshift(data.book);
                cloudTotalBytes = Number(data.totalBytes) || cloudTotalBytes;
                cloudMaxBytes = Number(data.maxBytes) || cloudMaxBytes;
                await saveBookToShelf({
                    id: bookId,
                    r2Key: data.book.r2Key,
                    uploadedAt: data.book.uploadedAt,
                    size: data.book.size
                });
            }
            showCloudBanner(`✅ Đã lưu an toàn trên Cloudflare R2 (${formatBytes(file.size)})`, false, 4500);
            if (uploadSection.style.display !== 'none') renderSavedBooksShelf();
        } catch (err) {
            showCloudBanner('⚠️ Lỗi lưu lên R2: ' + err.message, true, 6500);
        }
    }

    async function downloadAndOpenCloudBook(cloudBook) {
        const pin = (localStorage.getItem(STORAGE_SYNC_PIN) || '').trim();
        if (!pin) {
            alert('Hãy nhập Sync PIN trước để tải sách từ Cloudflare R2.');
            return;
        }
        showLoading(`Đang tải "${cloudBook.title}" từ Cloudflare R2...`);
        setProgress(15);
        try {
            const res = await fetch(`${BOOKS_API_BASE}/${encodeURIComponent(cloudBook.id)}`, {
                headers: { 'X-Sync-Pin': pin }
            });
            if (!res.ok) {
                const errJson = await res.json().catch(() => ({}));
                throw new Error(errJson.error || ('HTTP ' + res.status));
            }
            const blob = await res.blob();
            const ext = String(cloudBook.format || 'EPUB').toLowerCase() === 'pdf' ? 'pdf' : 'epub';
            const fName = cloudBook.fileName || (cloudBook.title + '.' + ext);
            const file = new File([blob], fName, { type: blob.type || (ext === 'pdf' ? 'application/pdf' : 'application/epub+zip') });

            chapters = ext === 'pdf' ? await parsePdf(file) : await parseEpub(file);
            fileNameEl.textContent = fName;
            currentFileMeta = {
                id: cloudBook.id,
                title: cloudBook.title || fName.replace(/\.[^.]+$/, ''),
                author: cloudBook.author || '',
                format: ext.toUpperCase()
            };
            activeChapterIndex = 0;

            await saveBookToShelf({
                id: cloudBook.id,
                title: currentFileMeta.title,
                author: cloudBook.author || '',
                coverDataUrl: cloudBook.coverDataUrl || (lastParsedBookMeta?.coverDataUrl || ''),
                fileName: fName,
                format: ext.toUpperCase(),
                size: blob.size || cloudBook.size || 0,
                chaptersCount: chapters.length,
                tags: Array.isArray(cloudBook.tags) ? cloudBook.tags : [],
                status: cloudBook.status || 'unread',
                r2Key: cloudBook.r2Key || '',
                uploadedAt: cloudBook.uploadedAt || Date.now(),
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
            await sleep(200);
            hideLoading();
            showReader();
            restoreSavedReadingPosition();
            showCloudBanner('☁️ Đã tải từ R2 và lưu cache offline trên máy', false, 4000);
        } catch (err) {
            hideLoading();
            alert('Không thể tải sách từ R2: ' + err.message);
        }
    }

    async function updateBookMetadata(bookId, patch, silent = false) {
        const localBook = await getBookFromShelfById(bookId);
        if (localBook) {
            await saveBookToShelf({ ...localBook, ...patch });
        }
        const pin = (localStorage.getItem(STORAGE_SYNC_PIN) || '').trim();
        const cloudIdx = cloudBooksCatalog.findIndex((b) => b.id === bookId);
        if (pin && cloudIdx >= 0) {
            try {
                const res = await fetch(`${BOOKS_API_BASE}/${encodeURIComponent(bookId)}`, {
                    method: 'PATCH',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Sync-Pin': pin
                    },
                    body: JSON.stringify(patch)
                });
                const data = await res.json().catch(() => ({}));
                if (res.ok && data.book) {
                    cloudBooksCatalog[cloudIdx] = data.book;
                } else if (!res.ok && !silent) {
                    throw new Error(data.error || ('HTTP ' + res.status));
                }
            } catch (err) {
                if (!silent) alert('Lỗi cập nhật Cloud R2: ' + err.message);
            }
        }
        renderSavedBooksShelf();
    }

    async function deleteBookEverywhere(bookId, scope) {
        if (scope === 'cloud') {
            const pin = (localStorage.getItem(STORAGE_SYNC_PIN) || '').trim();
            if (pin) {
                const res = await fetch(`${BOOKS_API_BASE}/${encodeURIComponent(bookId)}`, {
                    method: 'DELETE',
                    headers: { 'X-Sync-Pin': pin }
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) {
                    alert('Không thể xóa trên Cloud R2: ' + (data.error || ('HTTP ' + res.status)));
                    return false;
                }
                cloudBooksCatalog = cloudBooksCatalog.filter((b) => b.id !== bookId);
                cloudTotalBytes = Number(data.totalBytes) || 0;
            }
        }
        await deleteBookFromShelf(bookId);
        renderSavedBooksShelf();
        return true;
    }

    async function downloadOriginalFromCloud(book) {
        const pin = (localStorage.getItem(STORAGE_SYNC_PIN) || '').trim();
        if (!pin) {
            alert('Hãy nhập Sync PIN để tải file gốc từ Cloud R2.');
            return;
        }
        try {
            const res = await fetch(`${BOOKS_API_BASE}/${encodeURIComponent(book.id)}`, {
                headers: { 'X-Sync-Pin': pin }
            });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = book.fileName || (book.title + '.' + String(book.format || 'epub').toLowerCase());
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 3000);
        } catch (err) {
            alert('Không tải được file gốc: ' + err.message);
        }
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
            author: book.author || '',
            format: book.format || 'EPUB'
        };
        fileNameEl.textContent = book.fileName || (book.title + '.' + String(currentFileMeta.format).toLowerCase());

        const savedRec = getCurrentBookRecord();
        if (savedRec && typeof savedRec.chapterIndex === 'number' && chapters[savedRec.chapterIndex]) {
            activeChapterIndex = savedRec.chapterIndex;
        } else {
            activeChapterIndex = 0;
        }

        await saveBookToShelf({ ...book, lastOpenedAt: Date.now() });
        renderChapterList('');
        renderReaderContent();
        updateSidebarToggleIndicator();
        showReader();
        restoreSavedReadingPosition();
    }

    function openBookEditDialog(book) {
        if (!bookEditDialog || !book) return;
        editingBookId = book.id;
        const titleInput = document.getElementById('editBookTitle');
        const authorInput = document.getElementById('editBookAuthor');
        const statusSel = document.getElementById('editBookStatus');
        const tagsInput = document.getElementById('editBookTags');
        const infoEl = document.getElementById('editBookCloudInfo');
        const btnDl = document.getElementById('btnDownloadOriginalBook');
        const btnDelLocal = document.getElementById('btnDeleteLocalBook');
        const btnDelCloud = document.getElementById('btnDeleteCloudBook');

        if (titleInput) titleInput.value = book.title || '';
        if (authorInput) authorInput.value = book.author || '';
        if (statusSel) statusSel.value = book.status || 'unread';
        if (tagsInput) tagsInput.value = Array.isArray(book.tags) ? book.tags.join(', ') : '';
        if (infoEl) {
            const locText = book.hasCloud && book.hasLocal
                ? '☁️ Đã lưu trên Cloud R2 & cache trên máy'
                : (book.hasCloud ? '☁️ Đang lưu trên Cloud R2 (chưa tải về máy này)' : '📱 Chỉ đang lưu cục bộ trên máy này');
            infoEl.textContent = `${locText} • ${book.format} • ${formatBytes(book.size)}`;
        }
        if (btnDl) btnDl.style.display = book.hasCloud ? 'inline-flex' : 'none';
        if (btnDelLocal) btnDelLocal.style.display = book.hasLocal ? 'inline-flex' : 'none';
        if (btnDelCloud) btnDelCloud.style.display = book.hasCloud ? 'inline-flex' : 'none';

        if (typeof bookEditDialog.showModal === 'function') {
            bookEditDialog.showModal();
        }
    }

    function getStatusBadgeLabel(status) {
        if (status === 'finished') return '✅ Đã xong';
        if (status === 'reading') return '📖 Đang đọc';
        if (status === 'dnf') return '⏸ Tạm dừng';
        if (status === 'rereading') return '🔁 Đọc lại';
        return '🆕 Chưa đọc';
    }

    function buildMergedShelfItems(localBooks, progressMap) {
        const byId = new Map();
        localBooks.forEach((b) => {
            if (!b || !b.id) return;
            byId.set(b.id, {
                id: b.id,
                hasLocal: true,
                hasCloud: Boolean(b.r2Key),
                localRef: b,
                title: b.title || b.fileName || 'Sách không tên',
                author: b.author || '',
                coverDataUrl: b.coverDataUrl || '',
                fileName: b.fileName || '',
                format: b.format || 'EPUB',
                size: b.size || 0,
                chaptersCount: b.chaptersCount || (b.chapters ? b.chapters.length : 0),
                tags: Array.isArray(b.tags) ? b.tags : [],
                status: b.status || 'unread',
                lastOpenedAt: b.lastOpenedAt || 0,
                uploadedAt: b.uploadedAt || b.addedAt || 0
            });
        });

        cloudBooksCatalog.forEach((c) => {
            if (!c || !c.id) return;
            const prev = byId.get(c.id);
            if (prev) {
                prev.hasCloud = true;
                prev.cloudRef = c;
                prev.title = c.title || prev.title;
                prev.author = c.author || prev.author;
                prev.coverDataUrl = c.coverDataUrl || prev.coverDataUrl;
                prev.tags = Array.isArray(c.tags) && c.tags.length ? c.tags : prev.tags;
                prev.status = c.status || prev.status;
                prev.size = c.size || prev.size;
                prev.chaptersCount = c.chaptersCount || prev.chaptersCount;
                prev.uploadedAt = c.uploadedAt || prev.uploadedAt;
            } else {
                byId.set(c.id, {
                    id: c.id,
                    hasLocal: false,
                    hasCloud: true,
                    cloudRef: c,
                    title: c.title || c.fileName || 'Sách trên Cloud',
                    author: c.author || '',
                    coverDataUrl: c.coverDataUrl || '',
                    fileName: c.fileName || '',
                    format: c.format || 'EPUB',
                    size: c.size || 0,
                    chaptersCount: c.chaptersCount || 0,
                    tags: Array.isArray(c.tags) ? c.tags : [],
                    status: c.status || 'unread',
                    lastOpenedAt: c.updatedAt || c.uploadedAt || 0,
                    uploadedAt: c.uploadedAt || 0
                });
            }
        });

        return Array.from(byId.values()).map((item) => {
            const prog = progressMap[item.id] || {};
            const pct = Math.min(100, Math.max(0, Number(prog.percent) || 0));
            const effectiveStatus = (item.status === 'dnf' || item.status === 'rereading')
                ? item.status
                : (item.status === 'finished' || pct >= 98 ? 'finished' : (item.status === 'reading' || pct >= 3 ? 'reading' : 'unread'));
            return {
                ...item,
                status: effectiveStatus,
                percent: pct,
                chapterTitle: prog.chapterTitle || ''
            };
        });
    }

    function ensureShelfStructure() {
        if (savedBooksShelf.dataset.initialized === '1') return;
        savedBooksShelf.dataset.initialized = '1';
        savedBooksShelf.innerHTML = `
            <div class="saved-books-header">
                <div>
                    <h3 id="shelfTitleText">📚 Tủ sách Ebook Cloud</h3>
                    <span class="saved-books-hint" id="shelfSubHint">Đồng bộ Cloudflare R2 &amp; cache offline trên máy</span>
                </div>
                <div class="shelf-header-actions">
                    <button type="button" id="btnShelfRefreshCloud" class="tts-btn">🔄 Đồng bộ Cloud</button>
                </div>
            </div>
            <div class="shelf-quota-wrap" id="shelfQuotaWrap" style="display:none;">
                <div class="shelf-quota-top">
                    <span id="shelfQuotaLabel">R2 Cloud: 0 MB / 9.00 GB</span>
                    <span>Mức miễn phí $0 (&lt; 10 GB/tháng)</span>
                </div>
                <div class="shelf-quota-bar"><div class="shelf-quota-fill" id="shelfQuotaFill" style="width:0%"></div></div>
            </div>
            <div class="shelf-toolbar">
                <input type="text" id="shelfSearchInput" class="shelf-search-input" placeholder="Tìm theo tên sách, tác giả, thẻ...">
                <select id="shelfSortSelect" class="shelf-sort-select" title="Sắp xếp">
                    <option value="recent">Mở gần đây</option>
                    <option value="uploaded">Mới tải lên</option>
                    <option value="title">Tên A-Z</option>
                    <option value="progress">Tiến độ đọc</option>
                </select>
            </div>
            <div class="shelf-filter-pills" id="shelfStatusPills">
                <button type="button" class="shelf-pill active" data-status="all">Tất cả</button>
                <button type="button" class="shelf-pill" data-status="reading">📖 Đang đọc</button>
                <button type="button" class="shelf-pill" data-status="unread">🆕 Chưa đọc</button>
                <button type="button" class="shelf-pill" data-status="finished">✅ Đã xong</button>
                <button type="button" class="shelf-pill" data-status="rereading">🔁 Đọc lại</button>
                <button type="button" class="shelf-pill" data-status="dnf">⏸ Tạm dừng</button>
            </div>
            <div class="shelf-tag-row" id="shelfTagPills" style="display:none;"></div>
            <div class="saved-books-grid" id="savedBooksGrid"></div>
        `;

        const searchEl = document.getElementById('shelfSearchInput');
        if (searchEl) {
            searchEl.addEventListener('input', () => {
                shelfSearchQuery = searchEl.value.trim().toLowerCase();
                renderShelfGridOnly();
            });
        }
        const sortEl = document.getElementById('shelfSortSelect');
        if (sortEl) {
            sortEl.addEventListener('change', () => {
                shelfSortBy = sortEl.value;
                renderShelfGridOnly();
            });
        }
        document.getElementById('shelfStatusPills')?.querySelectorAll('[data-status]').forEach((btn) => {
            btn.addEventListener('click', () => {
                shelfStatusFilter = btn.dataset.status || 'all';
                document.getElementById('shelfStatusPills').querySelectorAll('[data-status]').forEach((b) => {
                    b.classList.toggle('active', b === btn);
                });
                renderShelfGridOnly();
            });
        });
        document.getElementById('btnShelfRefreshCloud')?.addEventListener('click', async () => {
            const pin = (localStorage.getItem(STORAGE_SYNC_PIN) || '').trim();
            if (!pin) {
                const entered = window.prompt('Nhập Sync PIN PlainReader để đồng bộ Tủ Sách Cloud R2:', '');
                if (!entered || !entered.trim()) return;
                const clean = entered.trim();
                if (window.PlainSync?.setPin) window.PlainSync.setPin(clean);
                else localStorage.setItem(STORAGE_SYNC_PIN, clean);
            }
            await fetchCloudBooksCatalog(false);
        });
    }

    function renderShelfGridOnly() {
        const grid = document.getElementById('savedBooksGrid');
        const tagRow = document.getElementById('shelfTagPills');
        if (!grid) return;

        const allTags = new Set();
        shelfBooksCache.forEach((b) => (b.tags || []).forEach((t) => allTags.add(t)));
        if (tagRow) {
            if (allTags.size > 0) {
                tagRow.style.display = 'flex';
                tagRow.innerHTML = '';
                const allBtn = document.createElement('button');
                allBtn.type = 'button';
                allBtn.className = 'shelf-pill' + (shelfTagFilter === '' ? ' active' : '');
                allBtn.textContent = '# Tất cả thẻ';
                allBtn.addEventListener('click', () => { shelfTagFilter = ''; renderShelfGridOnly(); });
                tagRow.appendChild(allBtn);

                Array.from(allTags).sort().forEach((tag) => {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'shelf-pill' + (shelfTagFilter === tag ? ' active' : '');
                    btn.textContent = '#' + tag;
                    btn.addEventListener('click', () => {
                        shelfTagFilter = shelfTagFilter === tag ? '' : tag;
                        renderShelfGridOnly();
                    });
                    tagRow.appendChild(btn);
                });
            } else {
                tagRow.style.display = 'none';
                tagRow.innerHTML = '';
            }
        }

        const filtered = shelfBooksCache.filter((b) => {
            if (shelfStatusFilter !== 'all' && b.status !== shelfStatusFilter) return false;
            if (shelfTagFilter && !(b.tags || []).includes(shelfTagFilter)) return false;
            if (shelfSearchQuery) {
                const hay = [b.title, b.author, b.format, ...(b.tags || [])].join(' ').toLowerCase();
                if (!hay.includes(shelfSearchQuery)) return false;
            }
            return true;
        });

        filtered.sort((a, b) => {
            if (shelfSortBy === 'title') return a.title.localeCompare(b.title, 'vi');
            if (shelfSortBy === 'progress') return b.percent - a.percent;
            if (shelfSortBy === 'uploaded') return (b.uploadedAt || 0) - (a.uploadedAt || 0);
            return (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0);
        });

        grid.innerHTML = '';
        if (filtered.length === 0) {
            grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:24px;color:var(--text-secondary);font-size:0.86rem;">Chưa có cuốn sách nào khớp bộ lọc. Hãy kéo thả file EPUB/PDF ở khung trên để lưu vào Tủ sách Cloud!</div>';
            return;
        }

        filtered.forEach((book) => {
            const card = document.createElement('div');
            card.className = 'saved-book-card';

            const row = document.createElement('div');
            row.className = 'saved-book-row';

            if (book.coverDataUrl) {
                const img = document.createElement('img');
                img.className = 'saved-book-cover';
                img.src = book.coverDataUrl;
                img.alt = book.title;
                row.appendChild(img);
            } else {
                const fb = document.createElement('div');
                fb.className = 'saved-book-cover-fallback';
                fb.innerHTML = `<span>${book.format}</span><span>📖</span>`;
                row.appendChild(fb);
            }

            const body = document.createElement('div');
            body.className = 'saved-book-body';

            const titleEl = document.createElement('div');
            titleEl.className = 'saved-book-title';
            titleEl.textContent = book.title;
            body.appendChild(titleEl);

            if (book.author) {
                const authEl = document.createElement('div');
                authEl.className = 'saved-book-author';
                authEl.textContent = book.author;
                body.appendChild(authEl);
            }

            const badges = document.createElement('div');
            badges.className = 'saved-book-badges';
            const cloudBadge = document.createElement('span');
            if (book.hasCloud && book.hasLocal) {
                cloudBadge.className = 'saved-book-cloud-badge is-synced';
                cloudBadge.textContent = '☁️ Cloud + Máy';
            } else if (book.hasCloud) {
                cloudBadge.className = 'saved-book-cloud-badge is-cloud-only';
                cloudBadge.textContent = '☁️ Trên Cloud';
            } else {
                cloudBadge.className = 'saved-book-cloud-badge';
                cloudBadge.textContent = '📱 Trên máy';
            }
            const statusBadge = document.createElement('span');
            statusBadge.className = 'saved-book-status-badge';
            statusBadge.textContent = getStatusBadgeLabel(book.status);
            badges.appendChild(cloudBadge);
            badges.appendChild(statusBadge);
            body.appendChild(badges);

            if (book.tags && book.tags.length > 0) {
                const tagWrap = document.createElement('div');
                tagWrap.className = 'saved-book-tags';
                book.tags.slice(0, 4).forEach((t) => {
                    const span = document.createElement('span');
                    span.className = 'saved-book-tag';
                    span.textContent = '#' + t;
                    tagWrap.appendChild(span);
                });
                body.appendChild(tagWrap);
            }

            row.appendChild(body);
            card.appendChild(row);

            const metaEl = document.createElement('div');
            metaEl.className = 'saved-book-meta';
            const extra = [];
            extra.push(`${book.percent}%`);
            if (book.chaptersCount) extra.push(`${book.chaptersCount} chương`);
            if (book.size) extra.push(formatBytes(book.size));
            metaEl.textContent = extra.join(' • ') + (book.chapterTitle ? ` • ${book.chapterTitle}` : '');
            card.appendChild(metaEl);

            const progTrack = document.createElement('div');
            progTrack.className = 'saved-book-progress';
            const progFill = document.createElement('div');
            progFill.className = 'saved-book-progress-fill';
            progFill.style.width = book.percent + '%';
            progTrack.appendChild(progFill);
            card.appendChild(progTrack);

            const actions = document.createElement('div');
            actions.className = 'saved-book-actions';

            const btnOpen = document.createElement('button');
            btnOpen.type = 'button';
            btnOpen.className = 'tts-btn primary';
            btnOpen.textContent = book.hasLocal
                ? (book.percent > 2 ? '▶ Đọc tiếp' : '📖 Mở đọc')
                : '☁️ Tải & Đọc';
            btnOpen.addEventListener('click', () => {
                if (book.hasLocal && book.localRef) {
                    openSavedBook(book.localRef);
                } else if (book.cloudRef) {
                    downloadAndOpenCloudBook(book.cloudRef);
                }
            });

            const btnEdit = document.createElement('button');
            btnEdit.type = 'button';
            btnEdit.className = 'tts-btn saved-book-del';
            btnEdit.title = 'Quản lý sách (đổi tên, thẻ, xóa)';
            btnEdit.textContent = '✏️';
            btnEdit.addEventListener('click', () => openBookEditDialog(book));

            actions.appendChild(btnOpen);
            actions.appendChild(btnEdit);
            card.appendChild(actions);
            grid.appendChild(card);
        });
    }

    async function renderSavedBooksShelf() {
        if (!savedBooksShelf) return;
        const localBooks = await loadBooksFromShelf();
        const progressMap = loadReaderProgressMap();
        shelfBooksCache = buildMergedShelfItems(localBooks, progressMap);

        const hasPin = Boolean((localStorage.getItem(STORAGE_SYNC_PIN) || '').trim());
        if (!shelfBooksCache.length && !hasPin) {
            savedBooksShelf.style.display = 'none';
            return;
        }

        savedBooksShelf.style.display = 'block';
        ensureShelfStructure();

        const titleText = document.getElementById('shelfTitleText');
        if (titleText) {
            titleText.textContent = `📚 Tủ sách Ebook Cloud (${shelfBooksCache.length})`;
        }

        const quotaWrap = document.getElementById('shelfQuotaWrap');
        const quotaLabel = document.getElementById('shelfQuotaLabel');
        const quotaFill = document.getElementById('shelfQuotaFill');
        if (quotaWrap && quotaLabel && quotaFill) {
            if (hasPin) {
                quotaWrap.style.display = 'block';
                const pct = Math.min(100, (cloudTotalBytes / Math.max(1, cloudMaxBytes)) * 100);
                quotaLabel.textContent = `Cloudflare R2: ${formatBytes(cloudTotalBytes)} / ${formatBytes(cloudMaxBytes)}`;
                quotaFill.style.width = pct.toFixed(2) + '%';
                quotaFill.classList.toggle('is-warn', pct >= 75 && pct < 92);
                quotaFill.classList.toggle('is-danger', pct >= 92);
            } else {
                quotaWrap.style.display = 'none';
            }
        }

        renderShelfGridOnly();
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

        const nextAutoStatus = pct >= 98 ? 'finished' : (pct >= 3 ? 'reading' : null);
        if (nextAutoStatus) {
            const cached = shelfBooksCache.find((b) => b.id === currentFileMeta.id);
            if (cached && cached.status !== nextAutoStatus && !(cached.status === 'finished' && nextAutoStatus === 'reading')) {
                cached.status = nextAutoStatus;
                updateBookMetadata(currentFileMeta.id, { status: nextAutoStatus }, true);
            }
        }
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

    window.addEventListener('plainreader:global-timer-ended', () => {
        if (ttsActive) stopTtsPlayback();
    });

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

    // =========================================
    // AI Book Companion (Workers AI /ai/book)
    // =========================================
    const readerAiDrawer = document.getElementById('readerAiDrawer');
    const readerAiOutput = document.getElementById('readerAiOutput');
    const readerAiInput = document.getElementById('readerAiInput');

    function renderAiTextHtml(raw) {
        return String(raw || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
            .replace(/^###?\s+(.+)$/gm, '<div style="font-weight:700;margin:8px 0 4px;color:#a29bfe;">$1</div>')
            .replace(/\n/g, '<br>');
    }

    function getActiveReaderAiContext() {
        const ch = viewMode === 'single'
            ? chapters[activeChapterIndex]
            : (chapters.find((c) => c.visible) || chapters[0]);
        const text = ch
            ? String(ch.content || '').slice(0, 12000)
            : Array.from(readerContent.querySelectorAll('.reader-paragraph')).map((p) => p.textContent).join('\n\n').slice(0, 12000);
        return {
            title: currentFileMeta?.title || fileNameEl?.textContent || 'Sách đang đọc',
            chapterTitle: ch?.title || getCurrentVisibleChapterTitle() || 'Chương hiện tại',
            text
        };
    }

    async function askReaderAi(mode, question = '') {
        if (!readerAiOutput) return;
        let pin = (localStorage.getItem(STORAGE_SYNC_PIN) || '').trim();
        if (!pin) {
            const entered = window.prompt('Nhập Sync PIN PlainReader để dùng Trợ lý AI Cloudflare:', '');
            if (!entered || !entered.trim()) return;
            pin = entered.trim();
            if (window.PlainSync?.setPin) window.PlainSync.setPin(pin);
            else localStorage.setItem(STORAGE_SYNC_PIN, pin);
        }
        const ctx = getActiveReaderAiContext();
        if (!ctx.text && !question) {
            readerAiOutput.textContent = 'Hãy mở một cuốn sách trước khi hỏi AI.';
            return;
        }
        readerAiOutput.innerHTML = '⏳ Đang phân tích nội dung chương bằng Cloudflare Workers AI...';
        try {
            const res = await fetch(AI_BOOK_ENDPOINT, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Sync-Pin': pin
                },
                body: JSON.stringify({
                    title: ctx.title,
                    chapterTitle: ctx.chapterTitle,
                    text: ctx.text,
                    question,
                    mode
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.answer) {
                throw new Error(data.error || ('HTTP ' + res.status));
            }
            readerAiOutput.innerHTML = renderAiTextHtml(data.answer);
        } catch (err) {
            readerAiOutput.textContent = '⚠️ Lỗi AI: ' + err.message;
        }
    }

    document.getElementById('btnOpenReaderAi')?.addEventListener('click', () => {
        if (!readerAiDrawer) return;
        const showing = readerAiDrawer.style.display !== 'none';
        readerAiDrawer.style.display = showing ? 'none' : 'flex';
    });
    document.getElementById('btnCloseReaderAi')?.addEventListener('click', () => {
        if (readerAiDrawer) readerAiDrawer.style.display = 'none';
    });
    document.getElementById('btnAiSummary')?.addEventListener('click', () => askReaderAi('summary'));
    document.getElementById('btnAiExplain')?.addEventListener('click', () => askReaderAi('explain'));
    document.getElementById('btnAiTakeaways')?.addEventListener('click', () => askReaderAi('takeaways'));
    document.getElementById('readerAiForm')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const q = (readerAiInput?.value || '').trim();
        if (!q) return;
        askReaderAi('chat', q);
    });

    if (window.PlainSync && typeof window.PlainSync.init === 'function') {
        window.PlainSync.init(() => {
            renderReaderHighlightsDrawer();
            fetchCloudBooksCatalog(true).then(() => renderSavedBooksShelf());
        });
    }

    document.getElementById('btnCloseBookEdit')?.addEventListener('click', () => {
        bookEditDialog?.close();
    });

    document.getElementById('btnSaveBookEdit')?.addEventListener('click', async () => {
        if (!editingBookId) return;
        const title = (document.getElementById('editBookTitle')?.value || '').trim();
        const author = (document.getElementById('editBookAuthor')?.value || '').trim();
        const status = document.getElementById('editBookStatus')?.value || 'unread';
        const rawTags = document.getElementById('editBookTags')?.value || '';
        const tags = rawTags.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 10);
        if (!title) {
            alert('Tên sách không được để trống.');
            return;
        }
        await updateBookMetadata(editingBookId, { title, author, status, tags }, false);
        bookEditDialog?.close();
    });

    document.getElementById('btnDownloadOriginalBook')?.addEventListener('click', () => {
        const book = shelfBooksCache.find((b) => b.id === editingBookId);
        if (book) downloadOriginalFromCloud(book);
    });

    document.getElementById('btnDeleteLocalBook')?.addEventListener('click', async () => {
        if (!editingBookId) return;
        await deleteBookEverywhere(editingBookId, 'local');
        bookEditDialog?.close();
    });

    document.getElementById('btnDeleteCloudBook')?.addEventListener('click', async () => {
        if (!editingBookId) return;
        if (!window.confirm('Xóa hẳn cuốn sách này khỏi Cloudflare R2 và máy hiện tại?')) return;
        await deleteBookEverywhere(editingBookId, 'cloud');
        bookEditDialog?.close();
    });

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
        await Promise.all([renderSavedBooksShelf(), fetchCloudBooksCatalog(true)]);
        try {
            const params = new URLSearchParams(window.location.search || '');
            const targetId = params.get('book');
            if (!targetId) return;
            const localMatch = await getBookFromShelfById(targetId);
            if (localMatch) {
                await openSavedBook(localMatch);
                return;
            }
            const cloudMatch = cloudBooksCatalog.find((b) => b && b.id === targetId);
            if (cloudMatch) {
                await downloadAndOpenCloudBook(cloudMatch);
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



