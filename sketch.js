/**
 * Vibe Live Sequencer
 * Core Logic - sketch.js
 */

let state = 'SPLASH';
let assetsConfig = [];
let loadedAssets = [];
let endAsset = null;
let currentIndex = 0;
let canvas;
let appAssetFolder = 'assets';

let settingsOverlay;
let settingsToggle;
let splashOverlay;
let isSettingsOpen = false;
let autoSortEnabled = false;
let userAssetOrder = []; // To store manual order

// Video playback options (loop) and master volume, persisted
let videoSettings = {};
let masterVolume = 1;
let storyConfigs = {};
let hasLocalServer = false;

// Drawing mode state (5 basic marker colors, curve strokes persisted per slide)
const MARKER_COLORS = [
    { name: 'Rojo', hex: '#ff3b30' },
    { name: 'Azul', hex: '#007aff' },
    { name: 'Amarillo', hex: '#ffcc00' },
    { name: 'Verde', hex: '#34c759' },
    { name: 'Blanco', hex: '#ffffff' }
];
const MARKER_WEIGHT = 16;
let isDrawMode = false;
let activeMarkerColor = MARKER_COLORS[0].hex;
let slideDrawings = {};
let currentStroke = null;
let drawToggle;
let drawToolbar;

// Project info state with Defaults
const DEFAULTS = {
    appTitle: 'El caracol y la ballena',
    appSubtitle: 'Un cuentacuentos digital',
    appTitleColor: '#ffffff',
    appSubtitleColor: '#ffffff'
};

let appMainTitle = 'Cuéntame';
let appTitle = '';
let appSubtitle = '';
let appTitleColor = '';
let appSubtitleColor = '';

// Interaction feedback
let clickFeedback = 0;
let clickSide = '';

async function setup() {
    canvas = createCanvas(windowWidth, windowHeight);
    canvas.parent('sketch-container');
    imageMode(CENTER);

    // Load persisted state
    appTitle = getItem('appTitle') || DEFAULTS.appTitle;
    appSubtitle = getItem('appSubtitle') || DEFAULTS.appSubtitle;
    appTitleColor = getItem('appTitleColor') || DEFAULTS.appTitleColor;
    appSubtitleColor = getItem('appSubtitleColor') || DEFAULTS.appSubtitleColor;
    autoSortEnabled = getItem('autoSortEnabled') === true;
    appAssetFolder = getItem('appAssetFolder') || 'assets';
    let savedOrder = getItem('userAssetOrder');
    if (savedOrder) userAssetOrder = savedOrder;
    let savedVideoSettings = getItem('videoSettings');
    if (savedVideoSettings && typeof savedVideoSettings === 'object') videoSettings = savedVideoSettings;
    let savedVol = getItem('masterVolume');
    if (typeof savedVol === 'number' && !isNaN(savedVol)) masterVolume = constrain(savedVol, 0, 1);
    let savedDrawings = getItem('slideDrawings');
    if (savedDrawings && typeof savedDrawings === 'object') slideDrawings = savedDrawings;
    let savedStoryConfigs = getItem('storyConfigs');
    if (savedStoryConfigs && typeof savedStoryConfigs === 'object') storyConfigs = savedStoryConfigs;

    canvas.elt.oncontextmenu = () => { if (state !== 'SPLASH') return false; };

    // p5.js 2.x async setup: update folders/assets and preload shared assets before draw() starts
    await triggerAutoUpdateAssets();
    try {
        endAsset = await loadImage('assetsDefault/theEND.gif');
    } catch (e) {
        console.warn('Could not load endAsset:', e);
    }

    createUI(); // Create UI early
    await createSplashScreen();
}

async function triggerAutoUpdateAssets() {
    try {
        const res = await fetch('/api/update-assets', { cache: 'no-store' });
        if (res.ok) hasLocalServer = true;
    } catch (e) {
        hasLocalServer = false;
    }
}

function saveStoryMetadataLocal() {
    if (!appAssetFolder) return;
    storyConfigs[appAssetFolder] = {
        appTitle,
        appSubtitle,
        appTitleColor,
        appSubtitleColor
    };
    storeItem('storyConfigs', storyConfigs);
    storeItem('appTitle', appTitle);
    storeItem('appSubtitle', appSubtitle);
    storeItem('appTitleColor', appTitleColor);
    storeItem('appSubtitleColor', appSubtitleColor);
}

function loadStoryMetadata(folderName, diskData = null) {
    let key = folderName || 'assets';
    let saved = storyConfigs[key];
    let disk = (!Array.isArray(diskData) && diskData && typeof diskData === 'object') ? diskData : null;

    let defaultTitle = (key === 'assets')
        ? DEFAULTS.appTitle
        : key.replace(/^assets_/, '').replace(/_/g, ' ');

    let src = saved || disk || {};
    appTitle = src.appTitle !== undefined ? src.appTitle : defaultTitle;
    appSubtitle = src.appSubtitle !== undefined ? src.appSubtitle : DEFAULTS.appSubtitle;
    appTitleColor = src.appTitleColor || DEFAULTS.appTitleColor;
    appSubtitleColor = src.appSubtitleColor || DEFAULTS.appSubtitleColor;
}

function applyLoadedStoryJson(rawData, folderName) {
    if (Array.isArray(rawData)) {
        assetsConfig = rawData;
        loadStoryMetadata(folderName, null);
    } else if (rawData && typeof rawData === 'object') {
        assetsConfig = Array.isArray(rawData.assets) ? rawData.assets : [];
        loadStoryMetadata(folderName, rawData);
    } else {
        assetsConfig = [];
        loadStoryMetadata(folderName, null);
    }
}

function getStoryDrawingsPayload(folderName) {
    let prefix = `${folderName || 'assets'}::`;
    let out = {};
    for (let fullKey in slideDrawings) {
        if (fullKey.startsWith(prefix)) {
            let slideName = fullKey.slice(prefix.length);
            let strokes = slideDrawings[fullKey];
            if (Array.isArray(strokes) && strokes.length > 0) {
                out[slideName] = strokes;
            }
        }
    }
    return out;
}

async function loadStoryDrawings(folderName) {
    let key = folderName || 'assets';
    try {
        let url = (key === 'assets') ? 'drawings.json' : `${key}/drawings.json`;
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) return;
        const diskDrawings = await res.json();
        if (diskDrawings && typeof diskDrawings === 'object') {
            for (let slideName in diskDrawings) {
                let fullKey = `${key}::${slideName}`;
                if (slideDrawings[fullKey] === undefined && Array.isArray(diskDrawings[slideName])) {
                    slideDrawings[fullKey] = diskDrawings[slideName];
                }
            }
        }
    } catch (e) { }
}

async function saveStoryToDisk(btnEl = null) {
    saveStoryMetadataLocal();
    try {
        const res = await fetch('/api/save-story', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                folder: appAssetFolder || 'assets',
                assetsOrder: assetsConfig,
                config: {
                    appTitle,
                    appSubtitle,
                    appTitleColor,
                    appSubtitleColor
                },
                drawings: getStoryDrawingsPayload(appAssetFolder || 'assets')
            })
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        hasLocalServer = true;
        if (btnEl) {
            btnEl.html('✅ Guardado');
            setTimeout(() => btnEl.html('💾 Guardar'), 1800);
        }
    } catch (e) {
        alert('Los cambios quedan memorizados en tu navegador.\n\nPara guardar en los archivos locales (assets.json y drawings.json), ejecuta la web en local con: node server.js');
    }
}

async function createSplashScreen() {
    splashOverlay = createDiv();
    splashOverlay.id('splash-overlay');
    createDiv(appMainTitle).addClass('splash-title').parent(splashOverlay);

    let pref = getItem('appLoadMethod');
    let btnContainer = createDiv().style('display', 'flex').style('gap', '20px').parent(splashOverlay);

    if (pref === 'local') {
        let btnLoc = createButton('Cuento local').addClass('load-assets-btn').parent(btnContainer);
        btnLoc.mousePressed(() => triggerLocalLoad());
    }

    let defContainer = createDiv().style('display', 'flex').style('flex-direction', 'column').style('gap', '10px').parent(btnContainer);

    let sel = createSelect().addClass('load-assets-select').parent(defContainer);
    sel.style('padding', '10px');
    sel.style('font-size', '16px');
    sel.style('border-radius', '8px');
    sel.style('background', '#333');
    sel.style('color', '#fff');
    sel.style('border', '1px solid #555');
    sel.hide();

    let btnDef = createButton('Cuentos de cuéntame').addClass('load-assets-btn').parent(defContainer);

    try {
        const res = await fetch('folders.json', { cache: 'no-store' });
        if (res.ok) {
            const folders = await res.json();
            if (folders && folders.length > 0) {
                sel.show();
                sel.option('assets (Default)', 'assets');
                for (let f of folders) {
                    sel.option(f, f);
                }
                sel.selected(appAssetFolder);
            }
        }
    } catch (e) {
        console.log("No folders.json found");
    }

    btnDef.mousePressed(() => {
        if (sel.elt.style.display !== 'none') {
            appAssetFolder = sel.value();
        } else {
            appAssetFolder = 'assets';
        }
        storeItem('appAssetFolder', appAssetFolder);
        storeItem('appLoadMethod', 'default');
        initApp('default');
    });
}

function triggerLocalLoad() {
    let input = document.createElement('input');
    input.type = 'file';
    input.webkitdirectory = true;
    input.onchange = async e => {
        let files = Array.from(e.target.files);
        let newConfig = []; let fileMap = {};
        for (let file of files) {
            let name = file.name;
            if (name.startsWith('.')) continue;
            let ext = name.split('.').pop().toLowerCase();
            if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'mp4', 'webm', 'mov', 'pdf'].includes(ext)) {
                newConfig.push(name); fileMap[name] = file;
            }
        }
        if (newConfig.length > 0) {
            assetsConfig = newConfig;
            storeItem('appLoadMethod', 'local');
            await initApp('local', fileMap);
        } else {
            alert("No se han encontrado archivos en esa carpeta.");
        }
    };
    input.click();
}

async function initApp(mode, fileMap = null) {
    splashOverlay.addClass('fade-out');
    requestFullscreenIfPossible();
    if (mode === 'default') {
        try {
            let targetJson = (appAssetFolder === 'assets') ? 'assets.json' : `${appAssetFolder}/assets.json`;
            const response = await fetch(targetJson, { cache: 'no-store' });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const rawData = await response.json();
            applyLoadedStoryJson(rawData, appAssetFolder);
            await loadStoryDrawings(appAssetFolder);
        } catch (e) {
            console.error("assets.json failed to load", e);
            loadStoryMetadata(appAssetFolder, null);
            if (location.protocol === 'file:') {
                alert('⚠️ Error: El proyecto debe abrirse desde un servidor local (node server.js), no desde file://');
            }
        }
    }
    if (!endAsset) {
        try {
            endAsset = await loadImage('assetsDefault/theEND.gif');
        } catch (e) { }
    }
    await loadAllAssets(fileMap);
    refreshUIContent(); // Update UI with loaded assets
    settingsToggle.style('display', 'flex'); // Show the settings gear once app starts
    if (drawToggle) drawToggle.style('display', 'flex');
    if (document.activeElement) document.activeElement.blur();
    currentIndex = 0;
    state = 'PLAYBACK';
    playCurrentAsset();
    preloadAdjacentVideos();
}

async function loadAllAssets(fileMap = null) {
    loadedAssets = [];
    let expandedConfig = [];
    let pdfCache = {};

    for (let entry of assetsConfig) {
        let filename = entry;
        let pageNum = null;
        if (entry.includes('#page=')) {
            let parts = entry.split('#page=');
            filename = parts[0];
            pageNum = parseInt(parts[1]);
        }

        let path = appAssetFolder + '/' + filename;
        if (fileMap && fileMap[filename]) {
            path = URL.createObjectURL(fileMap[filename]);
        } else {
            // Normalize to NFC before encoding to fix Windows/macOS Unicode mismatch
            // (e.g. filenames with accented chars like "CocheFantástico")
            path = encodeURI(path.normalize('NFC'));
        }
        let ext = filename.split('.').pop().toLowerCase();

        try {
            if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext)) {
                let img = await loadImage(path);
                loadedAssets.push({ name: filename, type: 'image', data: img, sourceUrl: path });
                expandedConfig.push(entry);
            } else if (['mp4', 'webm', 'mov', 'mkv'].includes(ext)) {
                let v = await new Promise((res, rej) => {
                    let settled = false;
                    const done = (vid) => { if (!settled) { settled = true; res(vid); } };
                    let vid = createVideo(path, () => done(vid));
                    vid.elt.preload = 'auto';
                    vid.elt.playsInline = true;
                    vid.hide(); vid.volume(masterVolume);
                    vid.elt.addEventListener('loadeddata', () => done(vid), { once: true });
                    vid.elt.onerror = () => { if (!settled) { settled = true; rej(new Error('Video codec not supported: ' + filename)); } };
                    setTimeout(() => { if (!settled) { settled = true; rej(new Error('Video load timeout: ' + filename)); } }, 30000);
                });
                let videoAsset = { name: filename, type: 'video', data: v, sourceUrl: path };
                loadedAssets.push(videoAsset);
                expandedConfig.push(entry);
            } else if (ext === 'pdf') {
                if (!pdfCache[path]) {
                    pdfCache[path] = await pdfjsLib.getDocument(path).promise;
                }
                let pdf = pdfCache[path];

                if (pageNum !== null) {
                    let pg = await renderPdfPage(pdf, pageNum);
                    loadedAssets.push({ name: `${filename} (Pag ${pageNum})`, type: 'image', data: pg, sourceUrl: path });
                    expandedConfig.push(entry);
                } else {
                    for (let i = 1; i <= pdf.numPages; i++) {
                        let pg = await renderPdfPage(pdf, i);
                        let pageEntry = `${filename}#page=${i}`;
                        loadedAssets.push({ name: `${filename} (Pag ${i})`, type: 'image', data: pg, sourceUrl: path });
                        expandedConfig.push(pageEntry);
                    }
                }
            }
        } catch (err) {
            console.error("Error loading asset:", entry, err);
        }
    }
    assetsConfig = expandedConfig;

    if (autoSortEnabled) {
        performAutoSort();
    } else if (userAssetOrder && userAssetOrder.length === loadedAssets.length) {
        // Restore manual order if lengths match
        let reorderedAssets = [];
        let reorderedConfig = [];
        for (let name of userAssetOrder) {
            let idx = loadedAssets.findIndex(a => a.name === name);
            if (idx !== -1) {
                reorderedAssets.push(loadedAssets[idx]);
                reorderedConfig.push(assetsConfig[idx]);
            }
        }
        if (reorderedAssets.length === loadedAssets.length) {
            loadedAssets = reorderedAssets;
            assetsConfig = reorderedConfig;
        }
    }
}

async function renderPdfPage(pdf, num) {
    const page = await pdf.getPage(num);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    canvas.height = viewport.height;
    canvas.width = viewport.width;
    await page.render({ canvasContext: context, viewport: viewport }).promise;
    let pg = createGraphics(canvas.width, canvas.height);
    pg.drawingContext.drawImage(canvas, 0, 0);
    return pg;
}

function draw() {
    background(0);
    try {
        if (state === 'PLAYBACK') {
            if (isSettingsOpen) cursor(ARROW);
            else if (isDrawMode) cursor(CROSS);
            else cursor(HAND);
            renderPlayback();
            renderSlideDrawings();
            renderFeedbackOverlay();
        } else if (state === 'END') {
            if (isSettingsOpen) cursor(ARROW);
            else if (isDrawMode) cursor(CROSS);
            else cursor(HAND);
            renderEndScreen();
            renderSlideDrawings();
            renderFeedbackOverlay();
        } else {
            cursor(ARROW);
        }
    } catch (err) {
        console.error('Draw error:', err);
    }
}

function renderPlayback() {
    if (currentIndex === 0) { renderTitleSlide(); return; }
    let assetIdx = currentIndex - 1;
    if (assetIdx < 0 || assetIdx >= loadedAssets.length) { state = 'END'; return; }
    let asset = loadedAssets[assetIdx];
    if (!asset || !asset.data) return;
    let img = asset.data;
    if (asset.type === 'video') {
        let vidElt = img.elt;
        let w = (vidElt && vidElt.videoWidth) || img.width || 0;
        let h = (vidElt && vidElt.videoHeight) || img.height || 0;
        if (w > 0 && h > 0 && vidElt) {
            // Keep last decoded frame buffered so seeking backwards never flickers black
            if (!asset.lastFrameCanvas) {
                asset.lastFrameCanvas = document.createElement('canvas');
                asset.lastFrameCtx = asset.lastFrameCanvas.getContext('2d');
            }
            if (asset.lastFrameCanvas.width !== w || asset.lastFrameCanvas.height !== h) {
                asset.lastFrameCanvas.width = w;
                asset.lastFrameCanvas.height = h;
            }
            if (vidElt.readyState >= 2 && !vidElt.seeking) {
                asset.lastFrameCtx.drawImage(vidElt, 0, 0, w, h);
                asset.hasFrame = true;
            }
            if (asset.hasFrame) {
                let aspect = w / h;
                let dw, dh;
                if (width / height > aspect) { dh = height; dw = dh * aspect; }
                else { dw = width; dh = dw / aspect; }
                drawingContext.drawImage(asset.lastFrameCanvas, (width - dw) / 2, (height - dh) / 2, dw, dh);
            }
        }
        renderVideoBar(img);
        return;
    }

    let w = img.width; let h = img.height;
    if (w > 0 && h > 0) {
        let aspect = w / h;
        let dw, dh;
        if (width / height > aspect) { dh = height; dw = dh * aspect; }
        else { dw = width; dh = dw / aspect; }
        image(img, width / 2, height / 2, dw, dh);
    }
}

function renderVideoBar(v) {
    let dur = v.duration(); let cur = v.time();
    if (dur > 0) {
        let progress = cur / dur;
        fill(255, 100); noStroke(); rect(0, height - 10, width, 10);
        fill(255, 200); rect(0, height - 10, width * progress, 10);
    }
}

function renderTitleSlide() {
    push(); textAlign(CENTER, CENTER); textFont('Inter');
    fill(appTitleColor); noStroke(); textStyle(BOLD);
    let titleSize = min(width * 0.1, 120); textSize(titleSize);
    text(appTitle, width / 2, height / 2 - titleSize * 0.4);
    fill(appSubtitleColor); textStyle(NORMAL);
    let subSize = min(width * 0.04, 40); textSize(subSize);
    text(appSubtitle, width / 2, height / 2 + titleSize * 0.6);
    pop();
}

function renderFeedbackOverlay() {
    if (clickFeedback > 0) {
        noStroke(); fill(255, clickFeedback);
        if (clickSide === 'RIGHT') rect(width - 50, 0, 50, height);
        else rect(0, 0, 50, height);
        clickFeedback -= 15;
    }
}

function renderEndScreen() {
    if (endAsset) image(endAsset, width / 2, height / 2, width, height);
    else { fill(255); textAlign(CENTER, CENTER); textSize(60); text("EL FIN", width / 2, height / 2); }
}

function keyPressed(e) {
    if (isSettingsOpen || state === 'SPLASH') return;
    let tag = document.activeElement ? document.activeElement.tagName : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (key === 'ArrowRight' || keyCode === 39 || keyCode === RIGHT_ARROW) {
        if (e && e.preventDefault) e.preventDefault();
        navigateNext();
    } else if (key === 'ArrowLeft' || keyCode === 37 || keyCode === LEFT_ARROW) {
        if (e && e.preventDefault) e.preventDefault();
        navigatePrev();
    } else if (key === ' ') {
        if (e && e.preventDefault) e.preventDefault();
        togglePlayPause();
    } else if (key === 'Enter' || keyCode === 13 || keyCode === ENTER) {
        restartCurrentSlide();
    } else if (key === 'S' || key === 's') {
        saveCurrentConfig();
    } else if (key === 'D' || key === 'd') {
        toggleDrawMode();
    }
}

function mousePressed(e) {
    // If the click is on a UI element (not the canvas), ignore it
    if (e && e.target && canvas && e.target !== canvas.elt) return;
    if (isSettingsOpen || state === 'SPLASH') return;

    if (isDrawMode) {
        currentStroke = {
            color: activeMarkerColor,
            weight: MARKER_WEIGHT,
            points: [{ x: constrain(mouseX / width, 0, 1), y: constrain(mouseY / height, 0, 1) }]
        };
        return;
    }

    clickFeedback = 150;
    if (mouseX > width / 2) { clickSide = 'RIGHT'; navigateNext(); }
    else { clickSide = 'LEFT'; navigatePrev(); }
}

function mouseDragged(e) {
    if (!isDrawMode || !currentStroke || isSettingsOpen || state === 'SPLASH') return;
    if (e && e.target && canvas && e.target !== canvas.elt) return;

    let nx = constrain(mouseX / width, 0, 1);
    let ny = constrain(mouseY / height, 0, 1);
    let pts = currentStroke.points;
    let last = pts[pts.length - 1];
    let distPx = dist(last.x * width, last.y * height, nx * width, ny * height);
    if (distPx >= 3) {
        pts.push({ x: nx, y: ny });
    }
}

function mouseReleased() {
    if (!isDrawMode || !currentStroke) return;
    let key = getCurrentSlideKey();
    if (key) {
        if (!slideDrawings[key]) slideDrawings[key] = [];
        slideDrawings[key].push(currentStroke);
        storeItem('slideDrawings', slideDrawings);
    }
    currentStroke = null;
}

function mouseWheel(event) {
    if (isSettingsOpen) return;
    let assetIdx = currentIndex - 1;
    if (assetIdx >= 0 && assetIdx < loadedAssets.length) {
        let a = loadedAssets[assetIdx];
        if (a.type === 'video') {
            let step = event.delta > 0 ? 0.5 : -0.5;
            a.data.time(constrain(a.data.time() + step, 0, a.data.duration()));
        }
    }
}

function navigateNext() {
    stopCurrentAsset();
    if (state === 'END') {
        currentIndex = 0;
        state = 'PLAYBACK';
        preloadAdjacentVideos();
        return;
    }
    currentIndex = min(currentIndex + 1, loadedAssets.length + 1);
    if (currentIndex > loadedAssets.length) state = 'END';
    else { state = 'PLAYBACK'; playCurrentAsset(); preloadAdjacentVideos(); }
}

function navigatePrev() {
    stopCurrentAsset();
    currentIndex = max(0, currentIndex - 1);
    state = 'PLAYBACK';
    playCurrentAsset();
    preloadAdjacentVideos();
}

function jumpToAsset(idx) {
    stopCurrentAsset();
    currentIndex = idx + 1;
    state = 'PLAYBACK';
    // Small delay to prevent the global mousePressed from catching 
    // the click and navigating again immediately
    setTimeout(() => { if (isSettingsOpen) toggleSettings(); }, 10);
    playCurrentAsset();
    preloadAdjacentVideos();
}

function togglePlayPause() {
    let assetIdx = currentIndex - 1;
    if (assetIdx >= 0 && assetIdx < loadedAssets.length) {
        let a = loadedAssets[assetIdx];
        if (a.type === 'video') {
            if (a.data.elt.paused) a.data.play(); else a.data.pause();
        }
    }
}

async function warmupVideoAsset(asset) {
    if (!asset || asset.type !== 'video' || !asset.data || !asset.data.elt) return;
    if (asset.isWarming) return;
    let activeIdx = currentIndex - 1;
    if (loadedAssets[activeIdx] === asset) return;

    asset.isWarming = true;
    let vidElt = asset.data.elt;
    try {
        // Briefly play muted so the browser initializes the decoder & caches frame 0
        vidElt.muted = true;
        await vidElt.play();
        await new Promise(r => requestAnimationFrame(r));
        vidElt.pause();
        vidElt.currentTime = 0;

        let w = vidElt.videoWidth || 0;
        let h = vidElt.videoHeight || 0;
        if (w > 0 && h > 0 && vidElt.readyState >= 2) {
            asset.lastFrameCanvas = document.createElement('canvas');
            asset.lastFrameCanvas.width = w;
            asset.lastFrameCanvas.height = h;
            asset.lastFrameCtx = asset.lastFrameCanvas.getContext('2d');
            asset.lastFrameCtx.drawImage(vidElt, 0, 0, w, h);
            asset.hasFrame = true;
        }
        asset.lastWarmup = Date.now();
    } catch (e) {
        // Ignore if browser blocks muted autoplay
    } finally {
        asset.isWarming = false;
        // Restore options only if still not the active playing slide
        if (loadedAssets[currentIndex - 1] !== asset) {
            applyVideoOptions(asset);
        }
    }
}

function preloadAdjacentVideos() {
    // currentIndex 0 = Portada -> next asset index is 0
    // currentIndex k = asset k-1 -> next is k, prev is k-2
    let nextIdx = currentIndex;
    let prevIdx = currentIndex - 2;
    let now = Date.now();

    [nextIdx, prevIdx].forEach(idx => {
        if (idx >= 0 && idx < loadedAssets.length) {
            let a = loadedAssets[idx];
            if (a && a.type === 'video' && (!a.lastWarmup || now - a.lastWarmup > 8000)) {
                warmupVideoAsset(a);
            }
        }
    });
}

function getVideoKey(asset) {
    return `${appAssetFolder}::${asset.name}`;
}

function getVideoOptions(asset) {
    let key = getVideoKey(asset);
    let saved = videoSettings[key] || {};
    return { loop: Boolean(saved.loop), muted: Boolean(saved.muted) };
}

function setVideoOption(asset, prop, value) {
    let key = getVideoKey(asset);
    let current = getVideoOptions(asset);
    videoSettings[key] = { ...current, [prop]: value };
    storeItem('videoSettings', videoSettings);

    // Apply immediately if this video is currently active
    let activeIdx = currentIndex - 1;
    if (activeIdx >= 0 && loadedAssets[activeIdx] === asset) {
        applyVideoOptions(asset);
    }
    refreshUIContent();
}

function applyVideoOptions(asset) {
    if (!asset || asset.type !== 'video' || !asset.data) return;
    let opts = getVideoOptions(asset);
    asset.data.elt.loop = Boolean(opts.loop);
    asset.data.elt.muted = Boolean(opts.muted);
    asset.data.volume(opts.muted ? 0 : masterVolume);
}

function setMasterVolume(vol) {
    masterVolume = constrain(vol, 0, 1);
    storeItem('masterVolume', masterVolume);
    for (let asset of loadedAssets) {
        if (asset && asset.type === 'video' && asset.data) {
            let opts = getVideoOptions(asset);
            asset.data.volume(opts.muted ? 0 : masterVolume);
        }
    }
}

function restartCurrentSlide() {
    let assetIdx = currentIndex - 1;
    if (assetIdx >= 0 && assetIdx < loadedAssets.length) {
        let a = loadedAssets[assetIdx];
        if (a.type === 'video') {
            a.data.stop();
            applyVideoOptions(a);
            a.data.play();
        }
    }
}

function playCurrentAsset() {
    let assetIdx = currentIndex - 1;
    if (assetIdx >= 0 && assetIdx < loadedAssets.length) {
        let a = loadedAssets[assetIdx];
        if (a.type === 'video') {
            applyVideoOptions(a);
            a.data.play();
        }
    }
}

function stopCurrentAsset() {
    let assetIdx = currentIndex - 1;
    if (assetIdx >= 0 && assetIdx < loadedAssets.length) {
        let a = loadedAssets[assetIdx];
        if (a && a.type === 'video') {
            a.data.stop();
        }
    }
}

function getCurrentSlideKey() {
    if (state === 'END') return `${appAssetFolder}::__END__`;
    if (currentIndex === 0) return `${appAssetFolder}::__TITLE__`;
    let assetIdx = currentIndex - 1;
    if (assetIdx >= 0 && assetIdx < loadedAssets.length) {
        return `${appAssetFolder}::${loadedAssets[assetIdx].name}`;
    }
    return null;
}

function renderSlideDrawings() {
    let key = getCurrentSlideKey();
    let strokes = key && slideDrawings[key] ? slideDrawings[key] : [];
    if (strokes.length === 0 && !currentStroke) return;

    push();
    noFill();
    strokeCap(ROUND);
    strokeJoin(ROUND);
    for (let s of strokes) drawCurveStroke(s);
    if (currentStroke) drawCurveStroke(currentStroke);
    pop();
}

function drawCurveStroke(s) {
    if (!s || !s.points || s.points.length === 0) return;
    stroke(s.color || '#ffffff');
    strokeWeight(s.weight || MARKER_WEIGHT);
    let pts = s.points;
    if (pts.length === 1) {
        point(pts[0].x * width, pts[0].y * height);
    } else if (pts.length === 2) {
        line(pts[0].x * width, pts[0].y * height, pts[1].x * width, pts[1].y * height);
    } else {
        beginShape();
        splineVertex(pts[0].x * width, pts[0].y * height);
        for (let p of pts) {
            splineVertex(p.x * width, p.y * height);
        }
        let last = pts[pts.length - 1];
        splineVertex(last.x * width, last.y * height);
        endShape();
    }
}

function toggleDrawMode() {
    isDrawMode = !isDrawMode;
    if (drawToggle) {
        if (isDrawMode) drawToggle.addClass('active');
        else drawToggle.removeClass('active');
    }
    if (drawToolbar) {
        if (isDrawMode) drawToolbar.removeClass('hidden');
        else drawToolbar.addClass('hidden');
    }
    if (document.activeElement) document.activeElement.blur();
}

function undoLastStroke() {
    let key = getCurrentSlideKey();
    if (key && slideDrawings[key] && slideDrawings[key].length > 0) {
        slideDrawings[key].pop();
        storeItem('slideDrawings', slideDrawings);
    }
}

function clearSlideDrawing() {
    let key = getCurrentSlideKey();
    if (key) {
        slideDrawings[key] = [];
        storeItem('slideDrawings', slideDrawings);
    }
}

function requestFullscreenIfPossible() { try { if (!fullscreen()) fullscreen(true); } catch (e) { } }

function createUI() {
    console.log("Creating UI and Settings Toggle...");
    if (!settingsToggle) {
        settingsToggle = createButton('⚙️');
        settingsToggle.id('settings-toggle');
    }
    settingsToggle.mousePressed(toggleSettings);
    settingsToggle.hide();

    if (!drawToggle) {
        drawToggle = createButton('✏️');
        drawToggle.id('draw-toggle');
        drawToggle.attribute('title', 'Modo Dibujo (Tecla D)');
        drawToggle.mousePressed(toggleDrawMode);
        drawToggle.hide();
    }

    if (!drawToolbar) {
        drawToolbar = createDiv();
        drawToolbar.id('draw-toolbar');
        drawToolbar.addClass('hidden');
        renderDrawToolbar();
    }

    if (!settingsOverlay) settingsOverlay = createDiv().addClass('setup-ui hidden');
    refreshUIContent();
}

function renderDrawToolbar() {
    if (!drawToolbar) return;
    drawToolbar.html('');

    MARKER_COLORS.forEach(c => {
        let btn = createButton('');
        btn.addClass('draw-color-btn');
        if (activeMarkerColor === c.hex) btn.addClass('selected');
        btn.style('background-color', c.hex);
        btn.attribute('title', c.name);
        btn.parent(drawToolbar);
        btn.mousePressed(() => {
            activeMarkerColor = c.hex;
            renderDrawToolbar();
            if (document.activeElement) document.activeElement.blur();
        });
    });

    createButton('↩️').addClass('draw-action-btn').attribute('title', 'Deshacer trazo').parent(drawToolbar).mousePressed(() => {
        undoLastStroke();
        if (document.activeElement) document.activeElement.blur();
    });

    createButton('🗑️').addClass('draw-action-btn').attribute('title', 'Borrar dibujo').parent(drawToolbar).mousePressed(() => {
        clearSlideDrawing();
        if (document.activeElement) document.activeElement.blur();
    });
}

function refreshUIContent() {
    settingsOverlay.html('');
    let header = createDiv().addClass('ui-header').parent(settingsOverlay);
    createElement('h2', 'Asset Manager').parent(header);

    let actions = createDiv().addClass('ui-actions').parent(header);
    createButton('Reset').addClass('action-btn reset-btn').parent(actions).mousePressed(resetDefaults);

    let sortBtn = createButton('Auto Sort').addClass('action-btn').parent(actions).mousePressed(toggleAutoSort);
    if (autoSortEnabled) sortBtn.addClass('active-toggle');

    createButton('Sync Folder').addClass('action-btn').parent(actions).mousePressed(syncFolder);
    
    let selectDropdown = createSelect().addClass('action-btn').style('background', '#222').style('color', 'white').style('border', '1px solid #444').parent(actions);
    selectDropdown.option('Cuentos Locales...', '');
    
    triggerAutoUpdateAssets()
        .then(() => fetch('folders.json', { cache: 'no-store' }))
        .then(res => res.json())
        .then(folders => {
            folders.forEach(f => selectDropdown.option(f, f));
            if (appAssetFolder && appAssetFolder !== 'assets') {
                selectDropdown.value(appAssetFolder);
            }
        })
        .catch(e => console.log('No folders.json found', e));
        
    selectDropdown.changed(async () => {
        let folderName = selectDropdown.value();
        if (folderName) {
            try {
                const response = await fetch(`${folderName}/assets.json`, { cache: 'no-store' });
                if (!response.ok) {
                    throw new Error(`No se encontró ${folderName}/assets.json (HTTP ${response.status})`);
                }
                const rawData = await response.json();
                stopCurrentAsset();
                appAssetFolder = folderName;
                storeItem('appLoadMethod', 'default');
                storeItem('appAssetFolder', folderName);
                applyLoadedStoryJson(rawData, folderName);
                await loadStoryDrawings(folderName);
                await loadAllAssets();
                refreshUIContent();
                currentIndex = 0;
                state = 'PLAYBACK';
                playCurrentAsset();
                preloadAdjacentVideos();
            } catch (e) {
                console.error('Error al cambiar de cuento:', e);
                alert(`Error al cargar el cuento de ${folderName}: ${e.message}`);
            }
        }
    });

    let saveBtn = createButton('💾 Guardar').addClass('action-btn save-btn').parent(actions);
    saveBtn.attribute('title', 'Guardar título, subtítulo y orden en local (requiere node server.js)');
    saveBtn.mousePressed(() => saveStoryToDisk(saveBtn));

    createButton('✕ Close').addClass('action-btn').parent(actions).mousePressed(toggleSettings);

    let initialItem = createDiv().addClass('initial-item').parent(settingsOverlay);

    // Title
    let tRow = createDiv().addClass('ui-row-compact').parent(initialItem);
    let tFields = createDiv().addClass('fields-stack').parent(tRow);
    createElement('label', 'Título:').parent(tFields);
    let tIn = createInput(appTitle).parent(tFields).addClass('ui-input-small');
    tIn.style('color', appTitleColor);
    tIn.input(() => { appTitle = tIn.value(); saveStoryMetadataLocal(); });
    createCompactPicker(tRow, 'appTitleColor', tIn);

    // Subtitle
    let sRow = createDiv().addClass('ui-row-compact').parent(initialItem);
    let sFields = createDiv().addClass('fields-stack').parent(sRow);
    createElement('label', 'Subtítulo:').parent(sFields);
    let sIn = createInput(appSubtitle).parent(sFields).addClass('ui-input-small');
    sIn.style('color', appSubtitleColor);
    sIn.input(() => { appSubtitle = sIn.value(); saveStoryMetadataLocal(); });
    createCompactPicker(sRow, 'appSubtitleColor', sIn);

    // Master Volume
    let vRow = createDiv().addClass('ui-row-compact').style('margin-top', '8px').parent(initialItem);
    let vFields = createDiv().addClass('fields-stack').style('width', '100%').parent(vRow);
    let volLabel = createElement('label', `🔊 Volumen general: ${Math.round(masterVolume * 100)}%`).parent(vFields);
    let volSlider = createSlider(0, 1, masterVolume, 0.05).parent(vFields);
    volSlider.style('width', '100%');
    volSlider.style('accent-color', '#4CAF50');
    volSlider.input(() => {
        let val = parseFloat(volSlider.value());
        setMasterVolume(val);
        volLabel.html(`🔊 Volumen general: ${Math.round(masterVolume * 100)}%`);
    });

    if (loadedAssets.length === 0) {
        let w = createDiv().addClass('no-assets-warning').parent(settingsOverlay);
        w.html('<b>¡No hay assets!</b> Carga en <code>/assets</code> o usa <b>Sync Folder</b>.');
        settingsToggle.style('display', 'flex');
        settingsToggle.style('opacity', '1');
        settingsToggle.style('color', '#ff5555');
    } else {
        settingsToggle.style('color', 'white');
        settingsToggle.style('opacity', '');
    }

    let list = createElement('ul').addClass('asset-list').parent(settingsOverlay);

    // PORTADA
    let itemStart = createElement('li').addClass('asset-item fixed-item').parent(list);
    let thumbStart = createDiv().addClass('asset-thumbnail-container').parent(itemStart);
    thumbStart.mousePressed(() => {
        stopCurrentAsset();
        currentIndex = 0;
        state = 'PLAYBACK';
        preloadAdjacentVideos();
        setTimeout(() => { if (isSettingsOpen) toggleSettings(); }, 10);
    });
    createDiv('✨').addClass('asset-thumbnail').style('background', '#442222').parent(thumbStart);
    createDiv('👁️').addClass('eye-overlay').parent(thumbStart);
    createSpan("1. PORTADA (Título)").addClass('asset-name').style('font-weight', 'bold').style('color', '#ffffff').parent(itemStart);

    loadedAssets.forEach((asset, idx) => {
        let item = createElement('li').addClass('asset-item').parent(list);
        let thumb = createDiv().addClass('asset-thumbnail-container').parent(item);
        thumb.mousePressed(() => jumpToAsset(idx));
        if (asset.type === 'image') createImg(asset.sourceUrl).addClass('asset-thumbnail').parent(thumb);
        else createDiv('🎬').addClass('asset-thumbnail').style('background', '#333').parent(thumb);
        createDiv('👁️').addClass('eye-overlay').parent(thumb);
        createSpan((idx + 2) + '. ' + asset.name).addClass('asset-name').parent(item);

        if (asset.type === 'video') {
            let vOpts = getVideoOptions(asset);
            let vBtns = createDiv().addClass('video-options-btns').parent(item);

            let muteSvg = vOpts.muted
                ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line></svg>`
                : `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>`;

            let muteBtn = createButton(muteSvg).addClass('video-opt-btn').parent(vBtns);
            muteBtn.attribute('title', vOpts.muted ? 'Activar sonido' : 'Silenciar vídeo (Mute)');
            if (vOpts.muted) muteBtn.addClass('mute-active');
            muteBtn.mousePressed(e => {
                e.stopPropagation();
                setVideoOption(asset, 'muted', !vOpts.muted);
            });

            let loopBtn = createButton('🔁 Loop').addClass('video-opt-btn').parent(vBtns);
            if (vOpts.loop) loopBtn.addClass('active-toggle');
            loopBtn.mousePressed(e => {
                e.stopPropagation();
                setVideoOption(asset, 'loop', !vOpts.loop);
            });
        }

        if (!autoSortEnabled) {
            let btns = createDiv().addClass('reorder-btns').parent(item);
            createButton('▲').addClass('reorder-btn').parent(btns).mousePressed(e => { e.stopPropagation(); moveAsset(idx, -1) });
            createButton('▼').addClass('reorder-btn').parent(btns).mousePressed(e => { e.stopPropagation(); moveAsset(idx, 1) });

            // Drag and drop mechanics
            item.elt.setAttribute('draggable', 'true');

            item.elt.addEventListener('dragstart', (e) => {
                window._draggedItemIndex = idx;
                setTimeout(() => item.addClass('dragging'), 0);
            });

            item.elt.addEventListener('dragend', (e) => {
                item.removeClass('dragging');
                document.querySelectorAll('.asset-item').forEach(el => {
                    el.classList.remove('drag-over-top');
                    el.classList.remove('drag-over-bottom');
                });
                window._draggedItemIndex = undefined;
            });

            item.elt.addEventListener('dragover', (e) => {
                e.preventDefault();
                if (window._draggedItemIndex === undefined || window._draggedItemIndex === idx) return;

                let rect = item.elt.getBoundingClientRect();
                let relY = e.clientY - rect.top;
                if (relY < rect.height / 2) {
                    item.addClass('drag-over-top');
                    item.removeClass('drag-over-bottom');
                } else {
                    item.addClass('drag-over-bottom');
                    item.removeClass('drag-over-top');
                }
            });

            item.elt.addEventListener('dragleave', (e) => {
                item.removeClass('drag-over-top');
                item.removeClass('drag-over-bottom');
            });

            item.elt.addEventListener('drop', (e) => {
                e.preventDefault();
                item.removeClass('drag-over-top');
                item.removeClass('drag-over-bottom');

                let srcIdx = window._draggedItemIndex;
                if (srcIdx !== undefined && srcIdx !== idx) {
                    let targetIdx = idx;
                    let rect = item.elt.getBoundingClientRect();
                    if (e.clientY - rect.top >= rect.height / 2) targetIdx++; // drop below
                    if (targetIdx > srcIdx) targetIdx--; // adjust shift

                    let movedAsset = loadedAssets.splice(srcIdx, 1)[0];
                    loadedAssets.splice(targetIdx, 0, movedAsset);

                    let movedConf = assetsConfig.splice(srcIdx, 1)[0];
                    assetsConfig.splice(targetIdx, 0, movedConf);

                    userAssetOrder = loadedAssets.map(a => a.name);
                    storeItem('userAssetOrder', userAssetOrder);
                    refreshUIContent();
                }
            });
        }
    });

    // FIN
    let itemEnd = createElement('li').addClass('asset-item fixed-item').parent(list);
    let thumbEnd = createDiv().addClass('asset-thumbnail-container').parent(itemEnd);
    thumbEnd.mousePressed(() => {
        stopCurrentAsset();
        currentIndex = loadedAssets.length + 1;
        state = 'END';
        setTimeout(() => { if (isSettingsOpen) toggleSettings(); }, 10);
    });
    createDiv('🏁').addClass('asset-thumbnail').style('background', '#224422').parent(thumbEnd);
    createDiv('👁️').addClass('eye-overlay').parent(thumbEnd);
    createSpan((loadedAssets.length + 2) + ". FIN (Créditos)").addClass('asset-name').style('font-weight', 'bold').style('color', '#ffffff').parent(itemEnd);

    let legend = createDiv().addClass('ui-legend').parent(settingsOverlay);
    createDiv('<b>Navegación</b> Clic Mitad Derecha/Izquierda o Flechas ◀ ▶.').parent(legend);
    createDiv('<b>Vídeo</b> Rueda para "Scratch". Espacio para Pause.').parent(legend);
    createDiv('<b>Dibujo</b> Botón ✏️ o tecla D para activar rotulador.').parent(legend);
}

function createCompactPicker(parent, propName, targetEl = null) {
    let colorVal = window[propName];
    colorMode(HSB, 360, 100, 100); let c = color(colorVal);
    let curH = hue(c) || 0; let curS = saturation(c) || 0; let curB = brightness(c) || 100;
    colorMode(RGB, 255);

    let container = createDiv().addClass('compact-picker-row').parent(parent);
    let sbMap = createDiv().addClass('cp-sb-map').parent(container);
    let sbCursor = createDiv().addClass('cp-cursor').parent(sbMap);
    let hStrip = createDiv().addClass('cp-hue-strip').parent(container);
    let hCursor = createDiv().addClass('cp-cursor-hue').parent(hStrip);

    const update = () => {
        sbMap.style('background-color', `hsl(${curH},100%,50%)`);
        sbCursor.style('left', curS + '%'); sbCursor.style('top', (100 - curB) + '%');
        hCursor.style('bottom', (curH / 360 * 100) + '%');
        colorMode(HSB, 360, 100, 100);
        let finalC = color(curH, curS, curB);
        window[propName] = finalC.toString('#rrggbb');
        saveStoryMetadataLocal();
        if (targetEl) targetEl.style('color', window[propName]);
        colorMode(RGB, 255);
    };
    const handleSB = e => {
        let r = sbMap.elt.getBoundingClientRect();
        curS = constrain((e.clientX - r.left) / r.width * 100, 0, 100);
        curB = constrain(100 - (e.clientY - r.top) / r.height * 100, 0, 100);
        update();
    };
    const handleH = e => {
        let r = hStrip.elt.getBoundingClientRect();
        curH = constrain(360 - (e.clientY - r.top) / r.height * 360, 0, 360);
        update();
    };
    sbMap.elt.onmousedown = e => { window._dragSB = true; window._actSB = handleSB; handleSB(e); };
    hStrip.elt.onmousedown = e => { window._dragH = true; window._actH = handleH; handleH(e); };
    update();
}

if (!window.pickerBound) {
    window.addEventListener('mousemove', e => {
        if (window._dragSB && window._actSB) window._actSB(e);
        if (window._dragH && window._actH) window._actH(e);
    });
    window.addEventListener('mouseup', () => { window._dragSB = false; window._dragH = false; });
    window.pickerBound = true;
}

function resetDefaults() {
    if (confirm('¿Quieres borrar la memoria y restablecer los valores por defecto? Serás devuelto a la pantalla inicial.')) {
        appTitle = DEFAULTS.appTitle; appSubtitle = DEFAULTS.appSubtitle;
        appTitleColor = DEFAULTS.appTitleColor; appSubtitleColor = DEFAULTS.appSubtitleColor;
        storeItem('appTitle', appTitle); storeItem('appSubtitle', appSubtitle);
        storeItem('appTitleColor', appTitleColor); storeItem('appSubtitleColor', appSubtitleColor);
        removeItem('appLoadMethod');
        removeItem('autoSortEnabled');
        removeItem('userAssetOrder');
        removeItem('appAssetFolder');
        removeItem('videoSettings');
        removeItem('slideDrawings');
        removeItem('masterVolume');
        removeItem('storyConfigs');
        location.reload();
    }
}

function toggleSettings() {
    isSettingsOpen = !isSettingsOpen;
    if (isSettingsOpen) settingsOverlay.removeClass('hidden');
    else {
        settingsOverlay.addClass('hidden');
        requestFullscreenIfPossible();
        if (document.activeElement) document.activeElement.blur();
    }
}

function moveAsset(idx, dir) {
    if (autoSortEnabled) return;
    let nIdx = idx + dir;
    if (nIdx >= 0 && nIdx < loadedAssets.length) {
        [loadedAssets[idx], loadedAssets[nIdx]] = [loadedAssets[nIdx], loadedAssets[idx]];
        [assetsConfig[idx], assetsConfig[nIdx]] = [assetsConfig[nIdx], assetsConfig[idx]];
        userAssetOrder = loadedAssets.map(a => a.name);
        storeItem('userAssetOrder', userAssetOrder);
        refreshUIContent();
    }
}

function toggleAutoSort() {
    autoSortEnabled = !autoSortEnabled;
    storeItem('autoSortEnabled', autoSortEnabled);
    if (autoSortEnabled) {
        performAutoSort();
    } else {
        refreshUIContent();
    }
}

function performAutoSort() {
    loadedAssets.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    assetsConfig = loadedAssets.map(a => a.name);
    refreshUIContent();
}

async function syncFolder() {
    let input = document.createElement('input'); input.type = 'file'; input.webkitdirectory = true;
    input.onchange = async e => {
        let files = Array.from(e.target.files);
        let newConfig = []; let fileMap = {};
        for (let file of files) {
            let name = file.name;
            if (name.startsWith('.')) continue;
            let ext = name.split('.').pop().toLowerCase();
            if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'mp4', 'webm', 'mov', 'pdf'].includes(ext)) {
                newConfig.push(name); fileMap[name] = file;
            }
        }
        if (newConfig.length > 0) {
            assetsConfig = newConfig;
            storeItem('appLoadMethod', 'local');
            await loadAllAssets(fileMap);
            refreshUIContent();
        }
    };
    input.click();
}

function saveCurrentConfig() {
    saveJSON({
        appTitle,
        appSubtitle,
        appTitleColor,
        appSubtitleColor,
        assets: assetsConfig
    }, 'assets.json');
    console.log("Assets configuration saved locally.");
}
function windowResized() { resizeCanvas(windowWidth, windowHeight); }
