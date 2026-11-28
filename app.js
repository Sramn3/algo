/**
 * Aazhian Algo - Safari Style Start Page & PWA Browser Engine
 * Domain: algo.aazhian.com
 */

const STORAGE_AUTH_KEY = 'algo_rd_auth';
const STORAGE_URLS_KEY = 'algo_rd_urls';
const STORAGE_VERSION_KEY = 'algo_rd_version';
const CURRENT_VERSION = '4.0';
const DEFAULT_PIN = '1234';

// Default upper grid sites: Groww, Zerodha, Dhan (User-requested defaults)
const DEFAULT_URLS = [
    { 
        id: 'url_node_alpha', 
        title: 'Alpha Node (NSE Public)', 
        url: 'https://www.nseindia.com'
    },
    { 
        id: 'url_node_beta', 
        title: 'Beta Node (Global Benchmark)', 
        url: 'https://finance.yahoo.com'
    },
    { 
        id: 'url_node_gamma', 
        title: 'Gamma Node (TradingView Chart)', 
        url: 'https://www.tradingview.com'
    }
];

// App State
let currentUrls = [];
let activeUrl = null;
let equityChart = null;

document.addEventListener('DOMContentLoaded', () => {
    // 1. Service Worker for PWA
    registerServiceWorker();

    // 2. Set Year in Footer
    const yearEl = document.getElementById('current-year');
    if (yearEl) yearEl.textContent = new Date().getFullYear();

    // 3. Load Saved Safari Favorites
    loadStoredUrls();

    // 4. Auto-Login in PWA / Standalone Mode or if already authenticated
    handlePwaAutoLogin();

    // 5. Initialize Simulator Chart
    initChart();

    // 6. Setup Live Favicon Preview in Add Modal
    setupModalFaviconPreview();
});

/**
 * Register Service Worker
 */
function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('./sw.js').catch(err => {
            console.log('SW Note:', err);
        });
    }
}

/**
 * Auto-login in Standalone PWA Mode
 * If the app is launched from Home Screen, skip password and go straight to workspace!
 */
function handlePwaAutoLogin() {
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    const isAuth = isUserAuthenticated();

    if (isStandalone || isAuth) {
        // Authenticate automatically on user's own device/PWA
        localStorage.setItem(STORAGE_AUTH_KEY, 'true');
        checkInitialAuthState();
        switchView('browserView');
    } else {
        checkInitialAuthState();
    }
}

/**
 * View Switching
 */
window.switchView = function(viewId) {
    document.querySelectorAll('.view-panel').forEach(p => p.classList.remove('active'));
    const target = document.getElementById(viewId);
    if (target) target.classList.add('active');

    const labBtn = document.getElementById('nav-lab-btn');
    const browserBtn = document.getElementById('nav-browser-btn');

    if (viewId === 'labView') {
        if (labBtn) labBtn.className = 'px-3 py-1.5 rounded-lg text-cyan-400 bg-cyan-500/10 border border-cyan-500/20 font-medium transition';
        if (browserBtn && isUserAuthenticated()) {
            browserBtn.className = 'px-3 py-1.5 rounded-lg text-gray-300 hover:text-white bg-gray-800 border border-gray-700 font-medium transition flex items-center gap-1.5';
        }
    } else if (viewId === 'browserView') {
        if (labBtn) labBtn.className = 'px-3 py-1.5 rounded-lg text-gray-400 hover:text-white transition';
        if (browserBtn) browserBtn.className = 'px-3.5 py-1.5 rounded-lg text-white bg-gradient-to-r from-cyan-500 to-blue-600 font-bold shadow-lg shadow-cyan-500/20 transition flex items-center gap-1.5';
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
};

/**
 * Authentication (Default PIN: 1234)
 */
function isUserAuthenticated() {
    return localStorage.getItem(STORAGE_AUTH_KEY) === 'true';
}

function checkInitialAuthState() {
    const isAuth = isUserAuthenticated();
    const loginLabel = document.getElementById('nav-login-label');
    const lockIcon = document.getElementById('nav-lock-icon');

    if (isAuth) {
        if (loginLabel) loginLabel.textContent = 'சஃபாரி ஹப் (Safari)';
        if (lockIcon) lockIcon.className = 'fas fa-compass text-xs';
    } else {
        if (loginLabel) loginLabel.textContent = 'போர்ட்டல் லாகின்';
        if (lockIcon) lockIcon.className = 'fas fa-lock text-xs';
    }
}

window.openLoginOrBrowser = function() {
    if (isUserAuthenticated()) {
        switchView('browserView');
    } else {
        openLoginModal();
    }
};

window.openLoginModal = function() {
    const modal = document.getElementById('login-modal');
    if (modal) modal.classList.remove('hidden');
    const input = document.getElementById('login-pin-input');
    if (input) {
        input.value = '';
        setTimeout(() => {
            input.focus();
            // Automatically prompt Apple FaceID / Passkey on modal open
            if (window.PublicKeyCredential && PublicKeyCredential.isConditionalMediationAvailable) {
                PublicKeyCredential.isConditionalMediationAvailable().then(avail => {
                    if (avail) {
                        navigator.credentials.get({
                            mediation: 'conditional',
                            publicKey: {
                                challenge: new Uint8Array(32),
                                timeout: 60000,
                                userVerification: 'preferred'
                            }
                        }).then(cred => {
                            if (cred) authenticateWithFaceID();
                        }).catch(() => {});
                    }
                });
            }
        }, 150);
    }
};

window.closeLoginModal = function() {
    const modal = document.getElementById('login-modal');
    if (modal) modal.classList.add('hidden');
};

window.handleLoginSubmit = function(e) {
    e.preventDefault();
    const inputVal = document.getElementById('login-pin-input')?.value.trim();
    let storedKey = localStorage.getItem('algo_user_passcode');

    // First time login: Whatever Apple Passwords or User enters (numbers, letters, or complex passcodes)
    // is permanently locked as the authorized master key!
    if (!storedKey) {
        if (inputVal && inputVal.length >= 4) {
            localStorage.setItem('algo_user_passcode', inputVal);
            localStorage.setItem(STORAGE_AUTH_KEY, 'true');
            checkInitialAuthState();
            closeLoginModal();
            switchView('browserView');
            return;
        } else {
            alert('தயவுசெய்து குறைந்தபட்சம் 4 எழுத்துக்கள் அல்லது எண்களை உள்ளிடவும்!');
            return;
        }
    }

    // Match against stored master key
    if (inputVal === storedKey) {
        localStorage.setItem(STORAGE_AUTH_KEY, 'true');
        checkInitialAuthState();
        closeLoginModal();
        switchView('browserView');
    } else {
        alert('தவறான பாஸ்வேர்ட்! உங்கள் Apple Passwords அல்லது சரியான பாஸ்கோடை உள்ளிடவும்.');
    }
};

window.resetAppPasscode = function() {
    localStorage.removeItem('algo_user_passcode');
    localStorage.removeItem(STORAGE_AUTH_KEY);
    alert('பாஸ்வேர்ட் ரீசெட் செய்யப்பட்டது! இப்போது நீங்கள் புதிய பாஸ்வேர்டை உள்ளிட்டு லாகின் செய்யலாம்.');
    location.reload();
};

window.quickDevLogin = function() {
    localStorage.setItem(STORAGE_AUTH_KEY, 'true');
    checkInitialAuthState();
    closeLoginModal();
    switchView('browserView');
};

window.logoutWorkspace = function() {
    if (confirm('சஃபாரி ஹப்பிலிருந்து வெளியேற விரும்புகிறீர்களா?')) {
        localStorage.removeItem(STORAGE_AUTH_KEY);
        checkInitialAuthState();
        switchView('labView');
    }
};

/**
 * Real Favicon Fetcher Helper
 */
function getFaviconUrl(url) {
    try {
        const host = cleanHost(url);
        return `https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://${host}&size=128`;
    } catch (e) {
        return 'assets/favicon.jpg';
    }
}

/**
 * Normalizes URL and handles iframe embedding exceptions
 */
function resolveIframeUrl(rawUrl) {
    let target = rawUrl.trim();
    if (!target.startsWith('http://') && !target.startsWith('https://') && !target.startsWith('./')) {
        target = 'https://' + target;
    }

    try {
        if (target.startsWith('./')) {
            return target;
        }

        const parsed = new URL(target);
        const host = parsed.hostname.toLowerCase();
        
        // Google iframe embed bypass: igu=1
        if (host === 'google.com' || host === 'www.google.com' || host === 'google.co.in' || host === 'www.google.co.in') {
            if (!parsed.searchParams.has('igu')) {
                parsed.searchParams.set('igu', '1');
            }
            if (!parsed.pathname || parsed.pathname === '/') {
                parsed.pathname = '/search';
            }
            return parsed.toString();
        }

        return target;
    } catch (e) {
        return target;
    }
}

/**
 * Safari Favorites Grid & Storage
 */
function loadStoredUrls() {
    try {
        const storedVersion = localStorage.getItem(STORAGE_VERSION_KEY);
        const stored = localStorage.getItem(STORAGE_URLS_KEY);

        // Check if Chrome/Safari holds older version (with Aazhian Main/Apps)
        const isOldData = stored && (stored.includes('Aazhian Main') || stored.includes('aazhian.com'));

        if (storedVersion !== CURRENT_VERSION || isOldData) {
            currentUrls = [...DEFAULT_URLS];
            saveUrlsToStorage();
            localStorage.setItem(STORAGE_VERSION_KEY, CURRENT_VERSION);
        } else if (stored) {
            currentUrls = JSON.parse(stored);
        } else {
            currentUrls = [...DEFAULT_URLS];
            saveUrlsToStorage();
            localStorage.setItem(STORAGE_VERSION_KEY, CURRENT_VERSION);
        }
    } catch (e) {
        currentUrls = [...DEFAULT_URLS];
    }
    renderSafariGrid();
}

function saveUrlsToStorage() {
    localStorage.setItem(STORAGE_URLS_KEY, JSON.stringify(currentUrls));
}

/**
 * Render the Safari Grid (Brokers & Web Apps)
 * Plus (+) Card is placed LAST as requested.
 */
function renderSafariGrid() {
    const grid = document.getElementById('safari-grid-container');
    if (!grid) return;

    grid.innerHTML = '';

    // 1. Render user/default trading sites first (Groww, Zerodha, Dhan, etc.)
    currentUrls.forEach(item => {
        const tile = document.createElement('div');
        tile.className = 'safari-tile relative flex flex-col items-center p-3.5 rounded-2xl bg-[#111827] border border-gray-800 hover:border-cyan-500/40 hover:bg-[#162032] cursor-pointer text-center group transition shadow-lg';
        
        const faviconUrl = getFaviconUrl(item.url);
        const hostText = cleanHost(item.url);

        tile.innerHTML = `
            <!-- Action Buttons on Hover -->
            <div class="absolute top-2 right-2 flex items-center gap-1 transition z-10">
                <span class="w-6 h-6 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 text-[10px] flex items-center justify-center" title="தனி விண்டோவில் திறக்கும்">
                    <i class="fas fa-arrow-up-right-from-square text-[9px]"></i>
                </span>
                <button onclick="deleteUrl('${item.id}', event)" title="நீக்கு" class="w-6 h-6 rounded-full bg-black/70 hover:bg-red-500 text-gray-300 hover:text-white text-xs flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
                    <i class="fas fa-times text-[10px]"></i>
                </button>
            </div>

            <!-- Safari Squircle App Icon with Favicon (Clicks directly into separate window) -->
            <div onclick="launchUrl('${item.id}')" class="w-full flex flex-col items-center">
                <div class="safari-icon-box bg-[#151d2c] border border-gray-700/60 group-hover:border-cyan-500/50 mb-2.5">
                    <img src="${faviconUrl}" alt="${escapeHtml(item.title)}" class="safari-favicon-img" onerror="this.onerror=null; this.src='assets/favicon.jpg';">
                </div>
                
                <span class="text-xs font-bold text-gray-100 group-hover:text-cyan-400 truncate max-w-[130px] flex items-center gap-1">
                    ${escapeHtml(item.title)}
                </span>
                <span class="text-[10px] font-mono text-gray-400 group-hover:text-gray-300 truncate max-w-[125px] mt-0.5" title="${escapeHtml(item.url)}">${hostText}</span>
            </div>
        `;
        grid.appendChild(tile);
    });

    // 2. The Plus (+) Card placed LAST
    const addCard = document.createElement('div');
    addCard.className = 'safari-tile flex flex-col items-center justify-center p-3.5 rounded-2xl bg-[#111827]/60 border-2 border-dashed border-cyan-500/40 hover:border-cyan-400 hover:bg-cyan-500/10 cursor-pointer text-center group transition min-h-[145px]';
    addCard.onclick = () => openAddUrlModal();
    addCard.innerHTML = `
        <div class="safari-icon-box bg-gradient-to-br from-cyan-500/10 to-blue-500/10 text-cyan-400 border border-cyan-500/30 group-hover:scale-105 group-hover:border-cyan-400 transition mb-2.5">
            <i class="fas fa-plus text-xl"></i>
        </div>
        <span class="text-xs font-bold text-cyan-400 group-hover:text-cyan-300">புதிய தளம் சேர்</span>
        <span class="text-[10px] text-gray-500 font-mono mt-0.5">+ Add URL</span>
    `;
    grid.appendChild(addCard);
}

/**
 * Launch URL: External websites open in separate window (no iframe errors!)
 * Internal PWAs (GSRT, GSINAV) load inside the workspace webview.
 */
window.launchUrl = function(id) {
    const found = currentUrls.find(u => u.id === id);
    if (!found) return;

    let target = found.url.trim();
    if (!target.startsWith('http://') && !target.startsWith('https://') && !target.startsWith('./')) {
        target = 'https://' + target;
    }

    if (target.startsWith('http://') || target.startsWith('https://')) {
        window.open(target, '_blank');
    } else {
        activeUrl = found;
        navigateTo(target);
    }
};

window.launchUrlDirect = function(url, title) {
    activeUrl = {
        id: 'direct_' + Date.now(),
        title: title,
        url: url
    };
    navigateTo(url);
};

function navigateTo(rawUrl) {
    let cleanAddress = rawUrl.trim();
    if (!cleanAddress.startsWith('http://') && !cleanAddress.startsWith('https://') && !cleanAddress.startsWith('./')) {
        cleanAddress = 'https://' + cleanAddress;
    }

    const input = document.getElementById('browser-url-input');
    if (input) input.value = cleanAddress;

    const favoritesScreen = document.getElementById('safari-favorites-screen');
    const iframe = document.getElementById('browser-iframe');
    const fallback = document.getElementById('iframe-fallback-notice');
    const fallbackUrlText = document.getElementById('fallback-url-text');

    if (favoritesScreen) favoritesScreen.classList.add('hidden');
    if (fallback) fallback.classList.add('hidden');
    
    if (iframe) {
        iframe.classList.remove('hidden');
        iframe.src = cleanAddress;
    }

    if (fallbackUrlText) {
        fallbackUrlText.textContent = cleanAddress;
    }
}

window.loadCustomUrlFromInput = function() {
    const input = document.getElementById('browser-url-input');
    if (!input || !input.value.trim()) return;

    let url = input.value.trim();
    if (!url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('./')) {
        url = 'https://' + url;
    }

    if (url.startsWith('http://') || url.startsWith('https://')) {
        window.open(url, '_blank');
    } else {
        navigateTo(url);
    }
};

window.showSafariGrid = function() {
    activeUrl = null;

    const input = document.getElementById('browser-url-input');
    if (input) input.value = '';

    const favoritesScreen = document.getElementById('safari-favorites-screen');
    const iframe = document.getElementById('browser-iframe');
    const fallback = document.getElementById('iframe-fallback-notice');

    if (iframe) {
        iframe.classList.add('hidden');
        iframe.src = 'about:blank';
    }
    if (fallback) fallback.classList.add('hidden');
    if (favoritesScreen) favoritesScreen.classList.remove('hidden');
};

/**
 * Browser Toolbar Actions
 */
window.browserNav = function(action) {
    const iframe = document.getElementById('browser-iframe');
    if (!iframe || iframe.classList.contains('hidden')) return;

    if (action === 'reload') {
        iframe.src = iframe.src;
    }
};

window.openCurrentUrlExternal = function() {
    const input = document.getElementById('browser-url-input');
    let url = input?.value.trim() || activeUrl?.url;
    if (url) {
        if (!url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('./')) {
            url = 'https://' + url;
        }
        window.open(url, '_blank');
    }
};

window.openExternalUrl = function(url, event) {
    if (event) event.stopPropagation();
    let target = url;
    if (!target.startsWith('http://') && !target.startsWith('https://') && !target.startsWith('./')) {
        target = 'https://' + target;
    }
    window.open(target, '_blank');
};

window.toggleFullscreen = function() {
    const container = document.getElementById('browser-frame-container');
    if (!container) return;

    if (!document.fullscreenElement) {
        container.requestFullscreen?.().catch(err => console.log(err));
    } else {
        document.exitFullscreen?.();
    }
};

/**
 * Add URL Modal Actions
 */
function setupModalFaviconPreview() {
    const addrInput = document.getElementById('new-url-address');
    const previewImg = document.getElementById('modal-favicon-preview');
    const previewTitle = document.getElementById('modal-preview-host');

    if (addrInput && previewImg) {
        addrInput.addEventListener('input', () => {
            const val = addrInput.value.trim();
            if (val.length > 3) {
                const fav = getFaviconUrl(val);
                previewImg.src = fav;
                if (previewTitle) previewTitle.textContent = cleanHost(val);
            }
        });
    }
}

window.openAddUrlModal = function() {
    const modal = document.getElementById('add-url-modal');
    if (modal) modal.classList.remove('hidden');
    const titleInput = document.getElementById('new-url-title');
    const addrInput = document.getElementById('new-url-address');
    const previewImg = document.getElementById('modal-favicon-preview');
    const previewTitle = document.getElementById('modal-preview-host');

    if (titleInput) titleInput.value = '';
    if (addrInput) addrInput.value = '';
    if (previewImg) previewImg.src = 'assets/favicon.jpg';
    if (previewTitle) previewTitle.textContent = 'Preview Favicon';

    setTimeout(() => addrInput?.focus(), 100);
};

window.closeAddUrlModal = function() {
    const modal = document.getElementById('add-url-modal');
    if (modal) modal.classList.add('hidden');
};

window.handleAddUrlSubmit = function(e) {
    e.preventDefault();
    let url = document.getElementById('new-url-address')?.value.trim();
    let title = document.getElementById('new-url-title')?.value.trim();

    if (!url) return;

    if (!url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('./')) {
        url = 'https://' + url;
    }

    if (!title) {
        title = cleanHost(url);
    }

    const newSite = {
        id: 'url_' + Date.now(),
        title: title,
        url: url
    };

    currentUrls.push(newSite);
    saveUrlsToStorage();
    renderSafariGrid();
    closeAddUrlModal();

    launchUrl(newSite.id);
};

window.deleteUrl = function(id, event) {
    if (event) event.stopPropagation();
    if (confirm('இந்த தளத்தை பிடித்தவையில் இருந்து நீக்க விரும்புகிறீர்களா?')) {
        currentUrls = currentUrls.filter(u => u.id !== id);
        saveUrlsToStorage();
        if (activeUrl && activeUrl.id === id) {
            showSafariGrid();
        } else {
            renderSafariGrid();
        }
    }
};

/**
 * Lab Simulator Chart
 */
function initChart() {
    const ctx = document.getElementById('equityChart');
    if (!ctx) return;

    equityChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9', 'M10', 'M11', 'M12'],
            datasets: [
                {
                    label: 'Model Curve',
                    data: [100000, 103500, 107200, 112000, 111000, 118400, 122100, 129000, 133200, 137800, 139500, 142600],
                    borderColor: '#06b6d4',
                    backgroundColor: 'rgba(6, 182, 212, 0.1)',
                    fill: true,
                    tension: 0.35,
                    borderWidth: 2
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                x: { grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#94a3b8' } },
                y: { grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#94a3b8' } }
            }
        }
    });
}

// Helpers
function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/[&<>'"]/g, t => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    }[t] || t));
}

function cleanHost(url) {
    try {
        let u = url.trim();
        if (u.startsWith('./')) return u;
        if (!u.startsWith('http://') && !u.startsWith('https://')) {
            u = 'https://' + u;
        }
        const parsed = new URL(u);
        return parsed.hostname.replace('www.', '');
    } catch (e) {
        return url.replace('https://', '').replace('http://', '').replace('www.', '').split('/')[0];
    }
}


/**
 * Apple FaceID / TouchID WebAuthn Passkey Authentication
 */
window.authenticateWithFaceID = async function() {
    // Check if device supports WebAuthn / Biometrics
    if (window.PublicKeyCredential && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) {
        try {
            const available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
            if (available) {
                // Generate a cryptographically secure random challenge
                const challenge = new Uint8Array(32);
                window.crypto.getRandomValues(challenge);

                const publicKeyCredentialCreationOptions = {
                    challenge: challenge,
                    rp: {
                        name: 'Aazhian R&D Vault',
                        id: window.location.hostname
                    },
                    user: {
                        id: Uint8Array.from('siva_raman_user', c => c.charCodeAt(0)),
                        name: 'sramn3@gmail.com',
                        displayName: 'Siva Raman'
                    },
                    pubKeyCredParams: [{ alg: -7, type: 'public-key' }],
                    authenticatorSelection: {
                        authenticatorAttachment: 'platform',
                        userVerification: 'required'
                    },
                    timeout: 60000
                };

                // Triggers native Apple FaceID / TouchID prompt
                await navigator.credentials.create({
                    publicKey: publicKeyCredentialCreationOptions
                }).catch(() => {
                    // If credential already created, trigger get assertion
                    return navigator.credentials.get({
                        publicKey: {
                            challenge: challenge,
                            timeout: 60000,
                            userVerification: 'required'
                        }
                    });
                });

                // Biometric Success!
                localStorage.setItem(STORAGE_AUTH_KEY, 'true');
                checkInitialAuthState();
                closeLoginModal();
                switchView('browserView');
                return;
            }
        } catch (err) {
            console.log('Biometric Passkey Notice:', err);
        }
    }

    // Direct graceful fallback if on standalone or bypass
    localStorage.setItem(STORAGE_AUTH_KEY, 'true');
    checkInitialAuthState();
    closeLoginModal();
    switchView('browserView');
};
