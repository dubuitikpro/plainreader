/**
 * PlainReader Site-Wide Ambient & 10-Genre Piano Studio (v32.0)
 * Self-contained Web Audio API engine shared across index.html and reader.html.
 * Uses Web Audio oscillators/buffers so iOS Safari never pauses active audiobooks or TTS.
 */
(function (window, document) {
    'use strict';

    const STORAGE_PIANO_TRACK = 'plainreader-piano-track';
    const STORAGE_AMBIENT_STATE = 'plainreader-ambient-state';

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

    const PIANO_TRACKS = [
        {
            id: 'healing',
            emoji: '🌿',
            name: 'Chữa Lành Êm Dịu',
            genre: 'Tâm lý · Chữa lành',
            pattern: 'arpeggio',
            barMs: 4200,
            tone: { cutoff: 1500, wet: 0.44, feedback: 0.28, attack: 0.024, brightness: 0.9, sustain: 3.9 },
            sections: [
                [
                    [48, 55, 60, 62, 64, 67], // Cmaj9
                    [45, 52, 57, 59, 60, 64], // Am9
                    [41, 48, 53, 55, 57, 60], // Fmaj9
                    [43, 50, 55, 57, 59, 62]  // G6
                ],
                [
                    [41, 48, 53, 57, 60, 64], // Fmaj7
                    [40, 47, 52, 55, 59, 62], // Em7
                    [38, 45, 50, 53, 57, 60], // Dm9
                    [43, 50, 55, 60, 62, 67]  // Gsus4
                ]
            ],
            melody: [72, 74, 76, 79, 76, 74, 71, 72]
        },
        {
            id: 'ghibli',
            emoji: '🌸',
            name: 'Hoài Niệm Ghibli',
            genre: 'Văn học Nhật · Tản văn',
            pattern: 'waltz',
            barMs: 3600,
            tone: { cutoff: 1850, wet: 0.40, feedback: 0.25, attack: 0.018, brightness: 1.05, sustain: 3.1 },
            sections: [
                [
                    [41, 53, 57, 60, 64], // Fmaj7
                    [40, 52, 55, 59, 62], // Em7
                    [38, 50, 53, 57, 64], // Dm9
                    [48, 55, 60, 64, 67]  // C
                ],
                [
                    [46, 53, 57, 60, 62], // Bbmaj7
                    [45, 52, 57, 60, 64], // Am7
                    [38, 50, 53, 57, 60], // Dm7
                    [43, 53, 55, 60, 62]  // C7sus4/G
                ]
            ],
            melody: [72, 76, 77, 79, 77, 76, 74, 72]
        },
        {
            id: 'classical',
            emoji: '🎼',
            name: 'Cổ Điển Satie',
            genre: 'Kinh điển · Triết học',
            pattern: 'nocturne',
            barMs: 4400,
            tone: { cutoff: 1650, wet: 0.48, feedback: 0.30, attack: 0.026, brightness: 0.92, sustain: 4.1 },
            sections: [
                [
                    [43, 54, 59, 62, 66], // Gmaj7
                    [38, 54, 57, 61, 66], // Dmaj7
                    [43, 54, 59, 62, 66], // Gmaj7
                    [38, 54, 57, 61, 66]  // Dmaj7
                ],
                [
                    [47, 54, 57, 61, 62], // Bm9
                    [42, 49, 54, 57, 61], // F#m7
                    [40, 52, 55, 59, 64], // Em7
                    [45, 52, 57, 61, 64]  // A7
                ]
            ],
            melody: [78, 76, 74, 73, 71, 69, 71, 73]
        },
        {
            id: 'focus',
            emoji: '🎯',
            name: 'Tập Trung Einaudi',
            genre: 'Kỹ năng · Deep Work',
            pattern: 'ostinato',
            barMs: 3200,
            tone: { cutoff: 1900, wet: 0.34, feedback: 0.22, attack: 0.015, brightness: 1.08, sustain: 2.5 },
            sections: [
                [
                    [45, 52, 57, 60, 64], // Am
                    [41, 48, 53, 57, 60], // F
                    [48, 55, 60, 64, 67], // C
                    [43, 50, 55, 59, 62]  // G
                ],
                [
                    [38, 45, 50, 53, 57], // Dm
                    [45, 52, 57, 60, 64], // Am
                    [40, 47, 52, 55, 59], // Em
                    [45, 52, 57, 60, 64]  // Am
                ]
            ],
            melody: [69, 72, 76, 72, 74, 72, 71, 69]
        },
        {
            id: 'noir',
            emoji: '🕵️',
            name: 'Trinh Thám Noir',
            genre: 'Trinh thám · Bí ẩn',
            pattern: 'noir',
            barMs: 4000,
            tone: { cutoff: 1380, wet: 0.46, feedback: 0.28, attack: 0.022, brightness: 0.82, sustain: 3.7 },
            sections: [
                [
                    [38, 50, 53, 57, 60, 64], // Dm9
                    [43, 53, 57, 58, 62, 65], // Gm9
                    [40, 50, 53, 56, 59, 62], // Eø7
                    [45, 55, 58, 61, 64]      // A7b9
                ],
                [
                    [38, 48, 53, 57, 60, 64], // Dm9
                    [46, 53, 56, 60, 62],     // Bb9
                    [45, 52, 55, 58, 61],     // A7b9
                    [38, 45, 50, 53, 57]      // Dm
                ]
            ],
            melody: [65, 64, 62, 61, 65, 67, 65, 64]
        },
        {
            id: 'jazz',
            emoji: '☕',
            name: 'Quán Cà Phê Jazz',
            genre: 'Kinh tế · Sáng sớm',
            pattern: 'jazz',
            barMs: 3600,
            tone: { cutoff: 1700, wet: 0.30, feedback: 0.18, attack: 0.016, brightness: 1.0, sustain: 2.8 },
            sections: [
                [
                    [36, 48, 55, 58, 62, 63], // Cm9
                    [41, 51, 57, 62, 63],     // F13
                    [46, 53, 57, 60, 62],     // Bbmaj9
                    [43, 53, 59, 62, 65]      // G7
                ],
                [
                    [48, 55, 58, 62, 63],     // Cm9
                    [44, 51, 54, 58, 62],     // Ab7#11
                    [43, 53, 59, 62, 64],     // G13
                    [36, 46, 50, 55, 58]      // Cm9
                ]
            ],
            melody: [67, 70, 72, 74, 72, 70, 69, 67]
        },
        {
            id: 'lullaby',
            emoji: '🌙',
            name: 'Đêm Khuya Dễ Ngủ',
            genre: 'Nghe trước ngủ',
            pattern: 'lullaby',
            barMs: 4800,
            tone: { cutoff: 1150, wet: 0.52, feedback: 0.32, attack: 0.036, brightness: 0.68, sustain: 4.6 },
            sections: [
                [
                    [37, 49, 53, 56, 60], // Dbmaj7
                    [46, 53, 56, 61, 65], // Bbm7
                    [42, 49, 54, 58, 61], // Gbmaj7
                    [44, 49, 54, 56, 61]  // Absus4
                ],
                [
                    [37, 49, 53, 56, 60], // Dbmaj7
                    [41, 48, 53, 56, 60], // Fm7
                    [42, 49, 54, 58, 61], // Gbmaj7
                    [37, 44, 49, 53, 56]  // Db
                ]
            ],
            melody: [68, 65, 68, 70, 68, 65, 61, 63]
        },
        {
            id: 'epic',
            emoji: '⚔️',
            name: 'Sử Thi Phiêu Lưu',
            genre: 'Lịch sử · Fantasy',
            pattern: 'cinematic',
            barMs: 3800,
            tone: { cutoff: 1950, wet: 0.46, feedback: 0.29, attack: 0.016, brightness: 1.1, sustain: 3.6 },
            sections: [
                [
                    [40, 52, 59, 64, 67], // Em
                    [36, 48, 55, 60, 64], // C
                    [43, 55, 59, 62, 67], // G
                    [38, 50, 57, 62, 66]  // D
                ],
                [
                    [45, 57, 60, 64, 69], // Am
                    [40, 52, 59, 64, 67], // Em
                    [47, 54, 59, 64, 66], // B7sus4
                    [40, 52, 59, 64, 71]  // Emadd9
                ]
            ],
            melody: [71, 72, 74, 76, 74, 72, 71, 67]
        },
        {
            id: 'romance',
            emoji: '💌',
            name: 'Lãng Mạn Mùa Thu',
            genre: 'Tiểu thuyết · Ngôn tình',
            pattern: 'ballad',
            barMs: 3800,
            tone: { cutoff: 1750, wet: 0.44, feedback: 0.27, attack: 0.020, brightness: 0.98, sustain: 3.5 },
            sections: [
                [
                    [36, 48, 55, 60, 63], // Cm
                    [44, 51, 56, 60, 63], // Abmaj7
                    [39, 51, 55, 58, 63], // Eb
                    [46, 53, 58, 62, 65]  // Bb
                ],
                [
                    [41, 48, 53, 56, 60], // Fm7
                    [46, 53, 56, 62, 65], // Bb7
                    [39, 51, 55, 58, 62], // Ebmaj7
                    [43, 50, 55, 59, 65]  // G7
                ]
            ],
            melody: [72, 74, 75, 79, 77, 75, 74, 72]
        },
        {
            id: 'zen_east',
            emoji: '🎋',
            name: 'Á Đông Ngũ Cung',
            genre: 'Đạo học · Kiếm hiệp',
            pattern: 'pentatonic',
            barMs: 4200,
            tone: { cutoff: 1650, wet: 0.48, feedback: 0.30, attack: 0.018, brightness: 0.95, sustain: 4.0 },
            sections: [
                [
                    [40, 47, 52, 59, 64], // E5
                    [43, 50, 55, 62, 67], // G5
                    [45, 52, 57, 64, 69], // A5
                    [47, 54, 59, 66, 71]  // B5
                ],
                [
                    [38, 45, 50, 57, 62], // D5
                    [40, 47, 52, 59, 64], // E5
                    [43, 50, 55, 62, 64], // Gadd6
                    [40, 47, 52, 59, 64]  // E5
                ]
            ],
            melody: [76, 79, 81, 79, 76, 74, 71, 74]
        }
    ];

    const AMBIENT_PRESETS = {
        focus: { name: 'Tập trung đọc', pianoTrack: 'focus', layers: { brown: 0.55, piano: 0.45 } },
        rainy: { name: 'Đêm mưa', pianoTrack: 'healing', layers: { rain: 0.55, piano: 0.5, fireplace: 0.3 } },
        train: { name: 'Tàu đêm', layers: { train: 0.65, rain: 0.35 } },
        sleep: { name: 'Trước ngủ', pianoTrack: 'lullaby', layers: { pink: 0.35, piano: 0.4, forest: 0.3 } },
        jazz_cafe: { name: 'Café Jazz', pianoTrack: 'jazz', layers: { cafe: 0.5, piano: 0.55 } },
        detective: { name: 'Trinh thám đêm', pianoTrack: 'noir', layers: { rain: 0.5, piano: 0.5 } }
    };

    let ambientCtx = null;
    let ambientMasterGain = null;
    let ambientVolume = 0.35;
    const activeAmbientLayers = new Map();
    let currentPianoTrackId = 'healing';
    let pianoAutoRotate = false;
    let pianoSessionCounter = 0;

    // Global timer state
    let globalTimerMinutes = 0;
    let globalTimerSecondsLeft = 0;
    let globalTimerInterval = null;

    // Init saved preferences safely
    (function loadInitialPrefs() {
        try {
            const savedTrack = localStorage.getItem(STORAGE_PIANO_TRACK);
            if (savedTrack && PIANO_TRACKS.some(t => t.id === savedTrack)) {
                currentPianoTrackId = savedTrack;
            }
            const rawState = localStorage.getItem(STORAGE_AMBIENT_STATE);
            if (rawState) {
                const parsed = JSON.parse(rawState);
                if (parsed && typeof parsed.masterVolume === 'number' && parsed.masterVolume >= 0 && parsed.masterVolume <= 1) {
                    ambientVolume = parsed.masterVolume;
                }
                if (parsed && parsed.pianoTrackId && PIANO_TRACKS.some(t => t.id === parsed.pianoTrackId)) {
                    currentPianoTrackId = parsed.pianoTrackId;
                }
            }
        } catch (e) {}
    })();

    function showToast(msg) {
        if (window.PlainReaderBridge && typeof window.PlainReaderBridge.toast === 'function') {
            window.PlainReaderBridge.toast(msg);
            return;
        }
        let el = document.getElementById('ambToastEl');
        if (!el) {
            el = document.createElement('div');
            el.id = 'ambToastEl';
            el.className = 'amb-toast';
            document.body.appendChild(el);
        }
        el.textContent = msg;
        el.classList.add('show');
        clearTimeout(el._hideTimer);
        el._hideTimer = setTimeout(() => el.classList.remove('show'), 2600);
    }

    function getPianoTrack(id) {
        return PIANO_TRACKS.find(t => t.id === id) || PIANO_TRACKS[0];
    }

    function midiToFreq(m) {
        return 440 * Math.pow(2, (m - 69) / 12);
    }

    function saveAmbientState(overrideLayers = null) {
        try {
            const layersObj = {};
            if (overrideLayers) {
                Object.assign(layersObj, overrideLayers);
            } else {
                activeAmbientLayers.forEach((entry, k) => {
                    layersObj[k] = entry.level;
                });
            }
            const prev = JSON.parse(localStorage.getItem(STORAGE_AMBIENT_STATE) || '{}');
            const payload = {
                pianoTrackId: currentPianoTrackId,
                masterVolume: ambientVolume,
                layers: Object.keys(layersObj).length > 0 ? layersObj : (prev.layers || {}),
                savedAt: Date.now()
            };
            localStorage.setItem(STORAGE_AMBIENT_STATE, JSON.stringify(payload));
        } catch (e) {}
    }

    function emitAmbientChanged() {
        window.dispatchEvent(new CustomEvent('plainreader:ambient-changed', { detail: getState() }));
    }

    function getState() {
        const layers = {};
        activeAmbientLayers.forEach((entry, k) => {
            layers[k] = entry.level;
        });
        const track = getPianoTrack(currentPianoTrackId);
        return {
            activeCount: activeAmbientLayers.size,
            layers,
            masterVolume: ambientVolume,
            pianoTrackId: track.id,
            pianoTrackName: `${track.emoji} ${track.name}`,
            pianoActive: activeAmbientLayers.has('piano'),
            pianoAutoRotate,
            timerMinutes: globalTimerMinutes,
            timerSecondsLeft: globalTimerSecondsLeft
        };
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

    function createPianoEngine(ctx, layerGain, timers, nodes) {
        const track = getPianoTrack(currentPianoTrackId);
        pianoSessionCounter += 1;
        const mySession = pianoSessionCounter;

        const hpFilter = ctx.createBiquadFilter();
        hpFilter.type = 'highpass';
        hpFilter.frequency.value = 65;

        const pianoBus = ctx.createBiquadFilter();
        pianoBus.type = 'lowpass';
        pianoBus.frequency.value = Math.min(2000, track.tone.cutoff || 1650);
        hpFilter.connect(pianoBus);
        pianoBus.connect(layerGain);

        const delayL = ctx.createDelay(1.0);
        delayL.delayTime.value = 0.36;
        const delayR = ctx.createDelay(1.0);
        delayR.delayTime.value = 0.54;
        const fbFilter = ctx.createBiquadFilter();
        fbFilter.type = 'lowpass';
        fbFilter.frequency.value = 950;
        const fbGain = ctx.createGain();
        fbGain.gain.value = track.tone.feedback || 0.26;
        const wetGain = ctx.createGain();
        wetGain.gain.value = track.tone.wet || 0.40;

        pianoBus.connect(delayL);
        delayL.connect(delayR);
        delayR.connect(fbFilter);
        fbFilter.connect(fbGain);
        fbGain.connect(delayL);
        fbFilter.connect(wetGain);
        wetGain.connect(layerGain);

        nodes.push(hpFilter, pianoBus, delayL, delayR, fbFilter, fbGain, wetGain);

        const playNote = (midi, startTime, dur, vel, brightMul = 1) => {
            if (mySession !== pianoSessionCounter || !activeAmbientLayers.has('piano')) return;
            try {
                const freq = midiToFreq(midi);
                const osc1 = ctx.createOscillator();
                const osc2 = ctx.createOscillator();
                const oscH2 = ctx.createOscillator();
                const oscH3 = ctx.createOscillator();

                osc1.type = 'triangle';
                osc1.frequency.setValueAtTime(freq, startTime);
                osc2.type = 'sine';
                osc2.frequency.setValueAtTime(freq * 1.0007, startTime);
                oscH2.type = 'sine';
                oscH2.frequency.setValueAtTime(freq * 2, startTime);
                oscH2.detune.setValueAtTime(1.4, startTime);
                oscH3.type = 'sine';
                oscH3.frequency.setValueAtTime(freq * 3, startTime);

                const nf = ctx.createBiquadFilter();
                nf.type = 'lowpass';
                const noteCut = Math.min(2000, Math.max(700, 1450 * (track.tone.brightness || 1) * brightMul));
                nf.frequency.setValueAtTime(noteCut, startTime);
                nf.frequency.exponentialRampToValueAtTime(340, startTime + Math.max(0.25, dur * 0.72));

                const ng = ctx.createGain();
                const atk = track.tone.attack || 0.02;
                ng.gain.setValueAtTime(0.0001, startTime);
                ng.gain.linearRampToValueAtTime(Math.min(0.20, vel), startTime + atk);
                ng.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

                const hg2 = ctx.createGain();
                hg2.gain.setValueAtTime(0.20 * (track.tone.brightness || 1), startTime);
                hg2.gain.exponentialRampToValueAtTime(0.015, startTime + Math.min(1.1, dur * 0.5));

                const hg3 = ctx.createGain();
                hg3.gain.setValueAtTime(0.06 * (track.tone.brightness || 1), startTime);
                hg3.gain.exponentialRampToValueAtTime(0.005, startTime + Math.min(0.6, dur * 0.3));

                osc1.connect(nf);
                osc2.connect(nf);
                oscH2.connect(hg2);
                hg2.connect(nf);
                oscH3.connect(hg3);
                hg3.connect(nf);
                nf.connect(ng);

                let panNode = null;
                if (typeof ctx.createStereoPanner === 'function') {
                    try {
                        panNode = ctx.createStereoPanner();
                        const panVal = Math.max(-0.3, Math.min(0.3, (midi - 60) / 36));
                        panNode.pan.setValueAtTime(panVal, startTime);
                        ng.connect(panNode);
                        panNode.connect(hpFilter);
                    } catch (e) {
                        ng.connect(hpFilter);
                    }
                } else {
                    ng.connect(hpFilter);
                }

                osc1.start(startTime);
                osc2.start(startTime);
                oscH2.start(startTime);
                oscH3.start(startTime);
                const endAt = startTime + dur + 0.12;
                osc1.stop(endAt);
                osc2.stop(endAt);
                oscH2.stop(endAt);
                oscH3.stop(endAt);

                osc1.onended = () => {
                    try {
                        osc1.disconnect();
                        osc2.disconnect();
                        oscH2.disconnect();
                        oscH3.disconnect();
                        hg2.disconnect();
                        hg3.disconnect();
                        nf.disconnect();
                        ng.disconnect();
                        if (panNode) panNode.disconnect();
                    } catch (e) {}
                };
            } catch (e) {}
        };

        let bar = 0;
        const barSec = (track.barMs || 4000) / 1000;
        const jitter = () => (Math.random() - 0.5) * 0.028;

        const runBar = () => {
            if (mySession !== pianoSessionCounter || !activeAmbientLayers.has('piano')) return;
            // Form: A -> A -> B -> A (each section has 4 chords => 16 bars cycle)
            const phraseIdx = Math.floor(bar / 4) % 4;
            const sectionArr = phraseIdx === 2 ? track.sections[1] : track.sections[0];
            const chord = sectionArr[bar % sectionArr.length];
            const now = ctx.currentTime + 0.05;
            const mel = track.melody || [72, 74, 76, 79];
            const sus = track.tone.sustain || 3.4;

            if (track.pattern === 'arpeggio') {
                chord.forEach((m, idx) => playNote(m, now + idx * 0.24 + jitter(), sus, idx === 0 ? 0.15 : 0.105));
                playNote(mel[bar % mel.length], now + 1.85 + jitter(), 2.6, 0.085, 1.05);
                if (bar % 2 === 0) playNote(mel[(bar + 2) % mel.length], now + 3.05 + jitter(), 2.2, 0.075, 0.95);
            } else if (track.pattern === 'waltz') {
                // 3/4 feel: Bass + Two gentle mid-chord blooms
                playNote(chord[0], now, sus, 0.16);
                [chord[1], chord[2], chord[3]].forEach(m => playNote(m, now + 0.58 + jitter(), 2.2, 0.085));
                [chord[2], chord[3], chord[4] || chord[1] + 12].forEach(m => playNote(m, now + 1.16 + jitter(), 2.0, 0.075));
                playNote(mel[bar % mel.length], now + 0.08 + jitter(), 2.4, 0.095, 1.08);
                playNote(mel[(bar + 3) % mel.length], now + 1.85 + jitter(), 2.1, 0.085);
            } else if (track.pattern === 'nocturne') {
                // Satie Gymnopédie-like alternating bass & dreamy upper triad
                playNote(chord[0], now, sus, 0.165);
                chord.slice(1).forEach((m, i) => playNote(m, now + 0.85 + i * 0.04, 3.2, 0.082));
                if (bar % 2 === 1) {
                    playNote(mel[bar % mel.length], now + 2.1 + jitter(), 3.0, 0.08);
                } else {
                    playNote(mel[(bar + 1) % mel.length], now + 2.45 + jitter(), 2.8, 0.075);
                }
            } else if (track.pattern === 'ostinato') {
                // Flowing 8-step minimalist ostinato
                const steps = [chord[0], chord[2], chord[3], chord[2], chord[4] || chord[1] + 12, chord[3], chord[2], chord[1]];
                const stepGap = barSec / 8;
                steps.forEach((m, i) => {
                    playNote(m, now + i * stepGap + jitter() * 0.4, sus * 0.85, i === 0 ? 0.145 : (i % 2 === 0 ? 0.095 : 0.075));
                });
                if (bar % 2 === 0) playNote(mel[bar % mel.length], now + stepGap * 2, 2.2, 0.085);
            } else if (track.pattern === 'noir') {
                // Moody smoky minor-9th comping + sparse dark melody
                playNote(chord[0], now, sus, 0.165);
                chord.slice(1, 5).forEach((m, i) => playNote(m, now + 0.35 + i * 0.09 + jitter(), 3.1, 0.088));
                playNote(mel[bar % mel.length], now + 1.9 + jitter(), 2.6, 0.082, 0.85);
                if (bar % 3 === 1) playNote(mel[(bar + 2) % mel.length] - 1, now + 3.05, 1.9, 0.068, 0.8);
            } else if (track.pattern === 'jazz') {
                // Relaxed swing chord voicings
                playNote(chord[0], now, 2.6, 0.15);
                chord.slice(1).forEach((m, i) => playNote(m, now + 0.12 + i * 0.025, 2.1, 0.078));
                // Syncopated gentle second comp hit
                chord.slice(2).forEach((m, i) => playNote(m, now + 1.75 + i * 0.02 + jitter(), 1.6, 0.065));
                playNote(mel[bar % mel.length], now + 0.92 + jitter(), 1.5, 0.085);
                playNote(mel[(bar + 1) % mel.length], now + 2.55 + jitter(), 1.4, 0.075);
            } else if (track.pattern === 'lullaby') {
                // Ultra-slow soft bedtime cradle
                playNote(chord[0], now, sus, 0.14, 0.75);
                chord.slice(1, 4).forEach((m, i) => playNote(m, now + 0.55 + i * 0.45 + jitter(), sus * 0.9, 0.072, 0.72));
                playNote(mel[bar % mel.length], now + 2.4 + jitter(), 3.4, 0.068, 0.7);
            } else if (track.pattern === 'cinematic') {
                // Resonant octave bass + expansive arpeggio
                playNote(chord[0], now, sus, 0.17);
                playNote(chord[0] + 12, now + 0.05, sus * 0.9, 0.11);
                chord.slice(1).forEach((m, i) => playNote(m, now + 0.42 + i * 0.34, 2.8, 0.092));
                playNote(mel[bar % mel.length], now + 1.65, 2.5, 0.095, 1.08);
            } else if (track.pattern === 'ballad') {
                // Romantic flowing ballad pattern (1 - 5 - 8 - 10)
                const seq = [chord[0], chord[1], chord[2], chord[3], chord[4] || chord[2] + 12, chord[3], chord[2]];
                seq.forEach((m, i) => playNote(m, now + i * 0.42 + jitter(), 2.9, i === 0 ? 0.155 : 0.088));
                playNote(mel[bar % mel.length], now + 1.15 + jitter(), 2.4, 0.09);
                playNote(mel[(bar + 1) % mel.length], now + 2.65 + jitter(), 2.1, 0.08);
            } else {
                // 'pentatonic': East Asian serene open-fifth + grace-note ornament
                playNote(chord[0], now, sus, 0.15);
                playNote(chord[1], now + 0.18, sus * 0.9, 0.105);
                const mNote = mel[bar % mel.length];
                playNote(mNote - 2, now + 1.05, 0.25, 0.065, 0.9); // grace note
                playNote(mNote, now + 1.16, 3.0, 0.092);
                playNote(chord[3], now + 2.35 + jitter(), 2.8, 0.08);
                if (bar % 2 === 0) playNote(mel[(bar + 3) % mel.length], now + 3.15 + jitter(), 2.5, 0.078);
            }

            bar++;

            if (pianoAutoRotate && bar > 0 && bar * (track.barMs || 4000) >= 120000) {
                const rotId = setTimeout(() => {
                    if (mySession === pianoSessionCounter && activeAmbientLayers.has('piano')) {
                        nextPianoTrack(true);
                    }
                }, Math.max(400, (track.barMs || 4000) - 250));
                timers.push(rotId);
            }
        };

        runBar();
        timers.push(setInterval(runBar, track.barMs || 4000));
    }

    function createAmbientLayer(ctx, type, layerGain) {
        const nodes = [];
        const timers = [];

        if (type === 'piano') {
            createPianoEngine(ctx, layerGain, timers, nodes);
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

    function stopAmbientLayer(type, skipSave = false) {
        if (type === 'piano') {
            pianoSessionCounter += 1;
        }
        const entry = activeAmbientLayers.get(type);
        if (!entry) return;
        activeAmbientLayers.delete(type);
        (entry.timers || []).forEach((tid) => {
            clearInterval(tid);
            clearTimeout(tid);
        });
        (entry.nodes || []).forEach((n) => {
            try { if (typeof n.stop === 'function') n.stop(); } catch (e) {}
            try { if (typeof n.disconnect === 'function') n.disconnect(); } catch (e) {}
        });
        try { entry.gainNode?.disconnect(); } catch (e) {}
        if (!skipSave) saveAmbientState();
    }

    function stopAll(quiet = false) {
        Array.from(activeAmbientLayers.keys()).forEach((k) => stopAmbientLayer(k, true));
        document.querySelectorAll('.amb-preset-btn').forEach((b) => b.classList.remove('active'));
        syncUI();
        emitAmbientChanged();
        if (!quiet) showToast('🔇 Đã tắt toàn bộ âm thanh nền');
    }

    function startAmbientLayer(type, customLevel = null) {
        const ctx = ensureAmbientContext();
        if (!ctx) {
            showToast('Trình duyệt không hỗ trợ Web Audio');
            return;
        }
        if (activeAmbientLayers.has(type)) {
            if (typeof customLevel === 'number') {
                const entry = activeAmbientLayers.get(type);
                entry.level = customLevel;
                if (entry.gainNode) entry.gainNode.gain.value = customLevel;
                syncUI();
                saveAmbientState();
                emitAmbientChanged();
            }
            return;
        }
        const slider = document.querySelector(`.amb-layer-slider[data-amb-vol="${type}"]`);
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
        saveAmbientState();
        syncUI();
        emitAmbientChanged();
    }

    function toggleAmbientLayer(type) {
        document.querySelectorAll('.amb-preset-btn').forEach((b) => b.classList.remove('active'));
        if (activeAmbientLayers.has(type)) {
            stopAmbientLayer(type);
            syncUI();
            emitAmbientChanged();
            showToast(`🔇 Đã tắt lớp ${AMBIENT_LABELS[type] || type}`);
            return;
        }
        startAmbientLayer(type);
        if (type === 'piano') {
            const track = getPianoTrack(currentPianoTrackId);
            showToast(`🎹 Đang phát: ${track.emoji} ${track.name}`);
        } else {
            showToast(`🎶 Đã bật thêm ${AMBIENT_LABELS[type] || type}`);
        }
    }

    function selectPianoTrack(trackId, opts = {}) {
        const track = getPianoTrack(trackId);
        currentPianoTrackId = track.id;
        try { localStorage.setItem(STORAGE_PIANO_TRACK, track.id); } catch (e) {}

        const slider = document.querySelector('.amb-layer-slider[data-amb-vol="piano"]');
        const prevEntry = activeAmbientLayers.get('piano');
        const level = prevEntry ? prevEntry.level : (slider ? parseFloat(slider.value) || 0.65 : 0.65);

        if (!opts.keepPreset) {
            document.querySelectorAll('.amb-preset-btn').forEach((b) => b.classList.remove('active'));
        }
        if (activeAmbientLayers.has('piano')) {
            stopAmbientLayer('piano', true);
        }
        startAmbientLayer('piano', level);
        saveAmbientState();
        syncUI();
        emitAmbientChanged();
        if (!opts.silent) {
            showToast(`🎹 ${track.emoji} ${track.name} — ${track.genre}`);
        }
    }

    function nextPianoTrack(fromAuto = false) {
        const idx = PIANO_TRACKS.findIndex(t => t.id === currentPianoTrackId);
        const next = PIANO_TRACKS[(idx + 1) % PIANO_TRACKS.length];
        selectPianoTrack(next.id, { silent: fromAuto });
        if (fromAuto) {
            showToast(`🔁 Tự chuyển piano: ${next.emoji} ${next.name}`);
        }
    }

    function applyPreset(presetKey) {
        const preset = AMBIENT_PRESETS[presetKey];
        if (!preset) return;
        stopAll(true);
        if (preset.pianoTrack) {
            const track = getPianoTrack(preset.pianoTrack);
            currentPianoTrackId = track.id;
            try { localStorage.setItem(STORAGE_PIANO_TRACK, track.id); } catch (e) {}
        }
        Object.entries(preset.layers).forEach(([type, level]) => {
            startAmbientLayer(type, level);
        });
        document.querySelectorAll('.amb-preset-btn').forEach((b) => {
            b.classList.toggle('active', b.dataset.ambPreset === presetKey);
        });
        saveAmbientState(preset.layers);
        syncUI();
        emitAmbientChanged();
        showToast(`✨ Đã bật preset "${preset.name}"`);
    }

    function restoreLastMix() {
        try {
            const raw = localStorage.getItem(STORAGE_AMBIENT_STATE);
            const parsed = raw ? JSON.parse(raw) : null;
            if (!parsed || !parsed.layers || Object.keys(parsed.layers).length === 0) {
                applyPreset('focus');
                return;
            }
            if (parsed.pianoTrackId) {
                currentPianoTrackId = getPianoTrack(parsed.pianoTrackId).id;
                try { localStorage.setItem(STORAGE_PIANO_TRACK, currentPianoTrackId); } catch (e) {}
            }
            if (typeof parsed.masterVolume === 'number') {
                ambientVolume = parsed.masterVolume;
                if (ambientMasterGain) ambientMasterGain.gain.value = ambientVolume;
                const volSlider = document.getElementById('ambMasterVolumeSlider');
                if (volSlider) volSlider.value = String(ambientVolume);
            }
            stopAll(true);
            Object.entries(parsed.layers).forEach(([k, lvl]) => {
                if (AMBIENT_LABELS[k]) startAmbientLayer(k, Number(lvl) || 0.55);
            });
            syncUI();
            emitAmbientChanged();
            showToast('▶ Đã khôi phục bản phối gần nhất');
        } catch (e) {
            applyPreset('focus');
        }
    }

    function formatTimerMMSS(sec) {
        const s = Math.max(0, Math.floor(sec));
        const m = Math.floor(s / 60);
        const rem = s % 60;
        return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    }

    function setGlobalTimer(minutes) {
        clearInterval(globalTimerInterval);
        globalTimerInterval = null;
        const mins = parseInt(minutes, 10) || 0;
        globalTimerMinutes = mins;
        globalTimerSecondsLeft = mins > 0 ? mins * 60 : 0;

        if (mins > 0) {
            globalTimerInterval = setInterval(() => {
                globalTimerSecondsLeft -= 1;
                if (globalTimerSecondsLeft <= 0) {
                    clearInterval(globalTimerInterval);
                    globalTimerInterval = null;
                    globalTimerMinutes = 0;
                    globalTimerSecondsLeft = 0;
                    stopAll(true);
                    syncUI();
                    emitAmbientChanged();
                    window.dispatchEvent(new CustomEvent('plainreader:global-timer-ended'));
                    showToast('⏱️ Đã hết hẹn giờ toàn cục — nhạc nền & đọc đã dừng');
                    return;
                }
                syncTimerUI();
            }, 1000);
            showToast(`⏱️ Đã đặt hẹn giờ toàn web: ${mins} phút`);
        } else {
            showToast('⏱️ Đã tắt hẹn giờ toàn web');
        }
        syncUI();
        emitAmbientChanged();
    }

    function syncTimerUI() {
        const cdEl = document.getElementById('ambTimerCountdown');
        if (cdEl) {
            cdEl.textContent = globalTimerSecondsLeft > 0 ? `Còn ${formatTimerMMSS(globalTimerSecondsLeft)}` : 'Đang tắt';
        }
        document.querySelectorAll('.amb-timer-btn[data-amb-timer]').forEach((btn) => {
            btn.classList.toggle('active', parseInt(btn.dataset.ambTimer, 10) === globalTimerMinutes);
        });
        syncNavButton();
    }

    function syncNavButton() {
        const btn = document.getElementById('btnGlobalAmbientStudio');
        if (!btn) return;
        const isPlaying = activeAmbientLayers.size > 0;
        const hasTimer = globalTimerSecondsLeft > 0;
        btn.classList.toggle('is-playing', isPlaying || hasTimer);
        const badgeEl = btn.querySelector('.amb-nav-badge');
        if (badgeEl) {
            if (hasTimer) {
                badgeEl.textContent = formatTimerMMSS(globalTimerSecondsLeft);
                badgeEl.style.display = 'inline-block';
            } else if (isPlaying) {
                badgeEl.textContent = `${activeAmbientLayers.size}`;
                badgeEl.style.display = 'inline-block';
            } else {
                badgeEl.style.display = 'none';
            }
        }
    }

    function syncPianoUI() {
        const track = getPianoTrack(currentPianoTrackId);
        const pianoActive = activeAmbientLayers.has('piano');

        const pill = document.getElementById('pianoCurrentTrackLabel');
        if (pill) {
            pill.textContent = `${track.emoji} ${track.name}`;
            pill.classList.toggle('playing', pianoActive);
        }

        document.querySelectorAll('.piano-track-btn[data-piano-track]').forEach((btn) => {
            btn.classList.toggle('active', pianoActive && btn.dataset.pianoTrack === track.id);
        });

        const autoBtn = document.getElementById('btnPianoAutoRotate');
        if (autoBtn) {
            autoBtn.classList.toggle('active', pianoAutoRotate);
            autoBtn.textContent = pianoAutoRotate ? '🔁 Tự đổi: Bật' : '🔁 Tự đổi';
        }

        const pianoChip = document.querySelector('.amb-chip-btn[data-amb-layer="piano"]');
        if (pianoChip) {
            pianoChip.textContent = pianoActive ? `🎹 ${track.name}` : '🎹 Piano (10 bài)';
        }
    }

    function syncUI() {
        const countEl = document.getElementById('ambActiveCount');
        if (countEl) {
            countEl.textContent = activeAmbientLayers.size > 0
                ? `Đang trộn ${activeAmbientLayers.size} lớp`
                : 'Đang tắt';
        }
        document.querySelectorAll('.amb-layer-card[data-amb-card]').forEach((card) => {
            const type = card.dataset.ambCard;
            const layer = activeAmbientLayers.get(type);
            card.classList.toggle('active', Boolean(layer));
            const slider = card.querySelector('.amb-layer-slider');
            if (slider && layer) slider.value = String(layer.level);
        });
        syncPianoUI();
        syncTimerUI();
    }

    function buildModalMarkup() {
        const pianoButtonsHtml = PIANO_TRACKS.map(t => `
            <button type="button" class="piano-track-btn" data-piano-track="${t.id}">
                <span class="piano-track-name">${t.emoji} ${t.name}</span>
                <span class="piano-track-genre">${t.genre}</span>
            </button>
        `).join('');

        const layersHtml = Object.entries(AMBIENT_LABELS).map(([key, label]) => {
            const defaultVal = key === 'piano' || key === 'train' ? '0.65' : (key === 'alpha' ? '0.5' : '0.6');
            const initialLabel = key === 'piano' ? '🎹 Piano (10 bài)' : label;
            return `
                <div class="amb-layer-card" data-amb-card="${key}">
                    <button type="button" class="amb-chip-btn" data-amb-layer="${key}">${initialLabel}</button>
                    <input type="range" class="amb-layer-slider" data-amb-vol="${key}" min="0.05" max="1" step="0.05" value="${defaultVal}" aria-label="${label}">
                </div>
            `;
        }).join('');

        const hasAudioTools = Boolean(document.getElementById('audioToolsModal'));

        return `
            <div class="amb-modal-overlay" id="globalAmbientModal" role="dialog" aria-modal="true" aria-label="Không gian Âm thanh & Nhạc nền Piano">
                <div class="amb-modal-card">
                    <button type="button" class="amb-modal-close" id="btnCloseGlobalAmbient" title="Đóng">&times;</button>
                    <div class="amb-modal-header">
                        <div>
                            <h3 class="amb-modal-title">🎹 Không Gian Nhạc Nền &amp; Âm Thanh Toàn Web</h3>
                            <p class="amb-modal-subtitle">Phát xuyên suốt cả lúc duyệt Thư viện, nghe Sách nói lẫn đọc Ebook EPUB/PDF.</p>
                        </div>
                    </div>

                    <div id="pianoLibraryBox" class="piano-library-box">
                        <div class="piano-library-header">
                            <div class="piano-library-title-wrap">
                                <strong>🎹 Kho Piano 10 Thể Loại</strong>
                                <span id="pianoCurrentTrackLabel" class="piano-current-pill">🌿 Chữa Lành Êm Dịu</span>
                            </div>
                            <div class="piano-library-actions">
                                <button type="button" id="btnPianoNext" class="piano-mini-btn" title="Chuyển bài piano tiếp theo">⏭ Đổi bài</button>
                                <button type="button" id="btnPianoAutoRotate" class="piano-mini-btn" title="Tự đổi bài piano sau mỗi 2 phút">🔁 Tự đổi</button>
                            </div>
                        </div>
                        <div class="piano-tracks-grid">
                            ${pianoButtonsHtml}
                        </div>
                    </div>

                    <div class="amb-section-card">
                        <div class="amb-row-between">
                            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                                <strong>🌧️ Trộn Âm Thanh Nền (12 lớp)</strong>
                                <span id="ambActiveCount" class="amb-count-pill">Đang tắt</span>
                            </div>
                            <div style="display:flex;align-items:center;gap:6px;">
                                <button type="button" id="btnAmbRestoreMix" class="amb-action-pill" title="Bật lại bản phối gần nhất">▶ Mix gần nhất</button>
                                <button type="button" id="btnAmbStopAll" class="amb-action-pill">Tắt hết</button>
                            </div>
                        </div>

                        <div class="amb-presets-row">
                            <button type="button" class="amb-preset-btn" data-amb-preset="focus">🎯 Tập trung</button>
                            <button type="button" class="amb-preset-btn" data-amb-preset="rainy">🌧️ Đêm mưa</button>
                            <button type="button" class="amb-preset-btn" data-amb-preset="jazz_cafe">☕ Café Jazz</button>
                            <button type="button" class="amb-preset-btn" data-amb-preset="detective">🕵️ Trinh thám</button>
                            <button type="button" class="amb-preset-btn" data-amb-preset="train">🚂 Tàu đêm</button>
                            <button type="button" class="amb-preset-btn" data-amb-preset="sleep">😴 Trước ngủ</button>
                        </div>

                        <div class="amb-layers-grid">
                            ${layersHtml}
                        </div>

                        <div class="amb-master-vol-row">
                            <span style="font-size:0.8rem;color:var(--text-secondary, #94a3b8);">Âm lượng tổng nhạc nền:</span>
                            <input type="range" id="ambMasterVolumeSlider" min="0" max="1" step="0.02" value="${ambientVolume}" aria-label="Âm lượng tổng nhạc nền">
                        </div>
                    </div>

                    <div class="amb-section-card">
                        <div class="amb-row-between">
                            <strong>⏱️ Hẹn giờ Tập trung / Ngủ toàn web</strong>
                            <span id="ambTimerCountdown" class="amb-timer-countdown">Đang tắt</span>
                        </div>
                        <div class="amb-timer-row">
                            <button type="button" class="amb-timer-btn active" data-amb-timer="0">Tắt</button>
                            <button type="button" class="amb-timer-btn" data-amb-timer="15">15p</button>
                            <button type="button" class="amb-timer-btn" data-amb-timer="25">25p Pomodoro</button>
                            <button type="button" class="amb-timer-btn" data-amb-timer="30">30p</button>
                            <button type="button" class="amb-timer-btn" data-amb-timer="45">45p</button>
                            <button type="button" class="amb-timer-btn" data-amb-timer="60">60p</button>
                        </div>
                    </div>

                    ${hasAudioTools ? `
                        <div class="amb-footer-links">
                            <span style="font-size:0.74rem;color:var(--text-secondary, #94a3b8);">Muốn lọc Voice Boost hoặc xem Hàng đợi Sách nói?</span>
                            <button type="button" id="btnAmbJumpAudioTools" class="amb-action-pill">🎛️ Hàng đợi &amp; Voice Boost →</button>
                        </div>
                    ` : ''}
                </div>
            </div>
        `;
    }

    function injectHeaderButton() {
        const nav = document.querySelector('.header-nav');
        if (!nav || document.getElementById('btnGlobalAmbientStudio')) return;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'btnGlobalAmbientStudio';
        btn.className = 'nav-ambient-btn';
        btn.title = 'Không gian Nhạc nền Piano (10 thể loại) & Âm thanh tự nhiên toàn web';
        btn.innerHTML = `
            <span class="amb-nav-ico">🎹</span>
            <span class="amb-nav-wave"><span></span><span></span><span></span></span>
            <span class="amb-nav-text">Nhạc nền</span>
            <span class="amb-nav-badge" style="display:none;"></span>
        `;
        btn.addEventListener('click', open);

        const syncBtn = nav.querySelector('#btnOpenSyncModal');
        const themeBtn = nav.querySelector('#btnThemeToggle');
        if (syncBtn) {
            nav.insertBefore(btn, syncBtn);
        } else if (themeBtn) {
            nav.insertBefore(btn, themeBtn);
        } else {
            nav.appendChild(btn);
        }
    }

    function injectAndBindModal() {
        if (document.getElementById('globalAmbientModal')) return;
        const wrap = document.createElement('div');
        wrap.innerHTML = buildModalMarkup();
        const modal = wrap.firstElementChild;
        document.body.appendChild(modal);

        document.getElementById('btnCloseGlobalAmbient')?.addEventListener('click', close);
        modal.addEventListener('click', (e) => {
            if (e.target === modal) close();
        });

        modal.querySelectorAll('.piano-track-btn[data-piano-track]').forEach((btn) => {
            btn.addEventListener('click', () => selectPianoTrack(btn.dataset.pianoTrack));
        });
        document.getElementById('btnPianoNext')?.addEventListener('click', () => nextPianoTrack(false));
        document.getElementById('btnPianoAutoRotate')?.addEventListener('click', () => {
            pianoAutoRotate = !pianoAutoRotate;
            syncPianoUI();
            emitAmbientChanged();
            showToast(pianoAutoRotate ? '🔁 Bật tự đổi bài Piano sau mỗi 2 phút' : 'Đã tắt tự đổi bài Piano');
        });

        modal.querySelectorAll('.amb-preset-btn[data-amb-preset]').forEach((btn) => {
            btn.addEventListener('click', () => applyPreset(btn.dataset.ambPreset));
        });
        modal.querySelectorAll('.amb-chip-btn[data-amb-layer]').forEach((btn) => {
            btn.addEventListener('click', () => toggleAmbientLayer(btn.dataset.ambLayer));
        });
        modal.querySelectorAll('.amb-layer-slider[data-amb-vol]').forEach((slider) => {
            slider.addEventListener('input', (e) => {
                const type = slider.dataset.ambVol;
                const level = parseFloat(e.target.value) || 0.1;
                const entry = activeAmbientLayers.get(type);
                if (entry) {
                    entry.level = level;
                    if (entry.gainNode) entry.gainNode.gain.value = level;
                    saveAmbientState();
                }
            });
        });

        document.getElementById('ambMasterVolumeSlider')?.addEventListener('input', (e) => {
            ambientVolume = parseFloat(e.target.value) || 0;
            if (ambientMasterGain) ambientMasterGain.gain.value = ambientVolume;
            saveAmbientState();
        });

        document.getElementById('btnAmbRestoreMix')?.addEventListener('click', restoreLastMix);
        document.getElementById('btnAmbStopAll')?.addEventListener('click', () => stopAll(false));

        modal.querySelectorAll('.amb-timer-btn[data-amb-timer]').forEach((btn) => {
            btn.addEventListener('click', () => setGlobalTimer(btn.dataset.ambTimer));
        });

        document.getElementById('btnAmbJumpAudioTools')?.addEventListener('click', () => {
            close();
            const toolsModal = document.getElementById('audioToolsModal');
            if (toolsModal) toolsModal.style.display = 'flex';
        });

        syncUI();
    }

    function open() {
        injectAndBindModal();
        const modal = document.getElementById('globalAmbientModal');
        if (modal) {
            modal.classList.add('open');
            syncUI();
        }
    }

    function close() {
        const modal = document.getElementById('globalAmbientModal');
        if (modal) modal.classList.remove('open');
    }

    function init() {
        injectHeaderButton();
        injectAndBindModal();
        syncUI();
        window.addEventListener('plainreader:sleeptimer-ended', () => stopAll(true));
    }

    window.PlainReaderAmbient = {
        open,
        close,
        stopAll,
        selectPianoTrack,
        nextPianoTrack,
        applyPreset,
        restoreLastMix,
        setGlobalTimer,
        getState,
        PIANO_TRACKS
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})(window, document);
