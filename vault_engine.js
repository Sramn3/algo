/**
 * Aazhian Vault Engine — Google Apps Script & CSV Sheet Verifier + PIN-Bound Biometric Lock
 * - Never stores plain-text PINs in browser localStorage.
 * - Uses in-memory session status cache so WebAuthn Passkey enrollment runs within iOS user gesture (<5ms).
 * - Enrolls Passkey ONCE when missing; once enrolled, switch is OFF for all subsequent PIN logins.
 * - Any PIN edit or lockdown=YES in Google Sheet immediately revokes stale device tokens & Face ID.
 */
(function (global) {
  'use strict';

  const DEVICE_ID_KEY = 'aazhian_vault_device_id';
  const TOKEN_PREFIX = 'aazhian_vault_token_v3_';
  const FACEID_CRED_PREFIX = 'aazhian_vault_faceid_v3_';
  const FACEID_MISSING_FLAG_PREFIX = 'aazhian_vault_faceid_missing_v3_';
  const HASH_SALT = 'AAZHIAN_VAULT_V1';

  // In-memory only (cleared on reload; never persisted to localStorage)
  const statusMemoryCache = {};
  const faceIdSessionFails = {};
  const faceIdRelinkArmed = {};

  // Scrub legacy keys from earlier versions so v3 enrolls cleanly once and switches off
  [
    'aazhian_faceid_id',
    'aazhian_faceid_bound_pin',
    'aazhian_faceid_enrolled',
    'algo_rd_auth_v2',
    'aazhian_vault_token_MAIN',
    'aazhian_vault_token_GSRT',
    'aazhian_vault_token_GSINAV',
    'aazhian_vault_faceid_cred_MAIN',
    'aazhian_vault_faceid_cred_GSRT',
    'aazhian_vault_faceid_cred_GSINAV',
    'aazhian_vault_token_v2_MAIN',
    'aazhian_vault_token_v2_GSRT',
    'aazhian_vault_token_v2_GSINAV',
    'aazhian_vault_faceid_v2_MAIN',
    'aazhian_vault_faceid_v2_GSRT',
    'aazhian_vault_faceid_v2_GSINAV'
  ].forEach((k) => {
    try { localStorage.removeItem(k); } catch (_) {}
  });

  function isAppsScriptUrl(url) {
    return /^https:\/\/script\.google\.com\//i.test(String(url || '').trim());
  }

  function isStandalonePwa() {
    try {
      return Boolean(
        (global.navigator && global.navigator.standalone === true) ||
          (global.matchMedia && global.matchMedia('(display-mode: standalone)').matches)
      );
    } catch (_) {
      return false;
    }
  }

  function sha256Fallback(ascii) {
    const rightRotate = (val, amount) => (val >>> amount) | (val << (32 - amount));
    const mathPow = Math.pow;
    const maxWord = mathPow(2, 32);
    let result = '';
    const words = [];
    const asciiBitLength = ascii.length * 8;
    const hash = (sha256Fallback.h = sha256Fallback.h || []);
    const k = (sha256Fallback.k = sha256Fallback.k || []);
    let primeCounter = k.length;
    const isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    ascii += '\x80';
    while ((ascii.length % 64) - 56) ascii += '\x00';
    for (let i = 0; i < ascii.length; i++) {
      const j = ascii.charCodeAt(i);
      if (j >> 8) return '';
      words[i >> 2] |= j << (((3 - i) % 4) * 8);
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;

    for (let j = 0; j < words.length; ) {
      const w = words.slice(j, (j += 16));
      const oldHash = hash.slice(0);
      const h = hash.slice(0, 8);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15], w2 = w[i - 2];
        const a = h[0], e = h[4];
        const temp1 =
          h[7] +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & h[5]) ^ (~e & h[6])) +
          k[i] +
          (w[i] =
            i < 16
              ? w[i]
              : (w[i - 16] +
                  (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                  w[i - 7] +
                  (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
                0);
        const temp2 =
          (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & h[1]) ^ (a & h[2]) ^ (h[1] & h[2]));
        h.unshift((temp1 + temp2) | 0);
        h.pop();
        h[4] = (h[4] + temp1) | 0;
      }
      for (let i = 0; i < 8; i++) hash[i] = (hash[i] + h[i]) | 0;
      for (let i = 8; i < hash.length; i++) hash[i] = oldHash[i];
    }
    for (let i = 0; i < 8; i++) {
      for (let j = 3; j + 1; j--) {
        const b = (hash[i] >> (j * 8)) & 255;
        result += (b < 16 ? '0' : '') + b.toString(16);
      }
    }
    sha256Fallback.h = undefined;
    return result;
  }

  async function sha256Hex(text) {
    const utf8 = unescape(encodeURIComponent(text));
    if (global.crypto && global.crypto.subtle) {
      const buf = await global.crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(text)
      );
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    return sha256Fallback(utf8);
  }

  async function computePinHash(appKey, pin) {
    return sha256Hex(appKey.toUpperCase() + '::' + String(pin).trim() + '::' + HASH_SALT);
  }

  function getOrCreateDeviceId() {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      if (global.crypto && global.crypto.randomUUID) {
        id = global.crypto.randomUUID();
      } else {
        id = 'dev-' + Math.random().toString(36).slice(2) + '-' + Date.now().toString(36);
      }
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  }

  function parseCsvLine(line) {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  }

  async function callAppsScript(endpointUrl, payload) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 12000) : null;
    try {
      const fetchOpts = {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload)
      };
      if (controller) fetchOpts.signal = controller.signal;
      const res = await fetch(endpointUrl, fetchOpts);
      if (!res.ok) {
        throw new Error('HTTP ' + res.status);
      }
      return res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function fetchSheetRowCsv(appKey, sheetUrl) {
    const sep = sheetUrl.includes('?') ? '&' : '?';
    const res = await fetch(sheetUrl + sep + '_t=' + Date.now(), {
      cache: 'no-store',
      headers: { 'Pragma': 'no-cache', 'Cache-Control': 'no-cache' }
    });
    if (!res.ok) {
      throw new Error('HTTP ' + res.status);
    }
    const raw = await res.text();
    const lines = raw
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (lines.length < 2) {
      throw new Error('Empty Vault Sheet');
    }

    const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
    const idxId = headers.indexOf('app_id');
    const idxName = headers.indexOf('app_name');
    const idxKey = idxId !== -1 ? idxId : idxName;
    const idxPin = headers.indexOf('pin');
    const idxFace = headers.indexOf('face_id_enabled');
    const idxLockdown = headers.indexOf('lockdown');
    const idxUpdated = headers.indexOf('updated_at');

    if (idxKey === -1 || idxPin === -1) {
      throw new Error('Invalid Vault Sheet columns');
    }

    const target = appKey.toUpperCase();
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      const rowKey = (cols[idxKey] || '').trim().toUpperCase();
      const rowNameKey = idxName !== -1 ? (cols[idxName] || '').trim().toUpperCase() : '';
      if (rowKey === target || rowNameKey === target) {
        return {
          appId: target,
          appName: idxName !== -1 ? (cols[idxName] || target) : target,
          pin: (cols[idxPin] || '').trim(),
          faceIdEnabled: idxFace === -1 ? true : (cols[idxFace] || 'YES').toUpperCase() === 'YES',
          lockdown: idxLockdown !== -1 && (cols[idxLockdown] || 'NO').toUpperCase() === 'YES',
          updatedAt: idxUpdated !== -1 ? (cols[idxUpdated] || '') : ''
        };
      }
    }
    throw new Error('App row not found in Sheet: ' + target);
  }

  function clearAppTrust(appKey) {
    const key = appKey.toUpperCase();
    localStorage.removeItem(TOKEN_PREFIX + key);
    localStorage.removeItem(FACEID_CRED_PREFIX + key);
    localStorage.removeItem(FACEID_MISSING_FLAG_PREFIX + key);
  }

  function readAppToken(appKey) {
    try {
      const raw = localStorage.getItem(TOKEN_PREFIX + appKey.toUpperCase());
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  async function fetchRemoteStatus(appKey, endpointUrl) {
    const key = appKey.toUpperCase();
    let status;
    if (isAppsScriptUrl(endpointUrl)) {
      const data = await callAppsScript(endpointUrl, { action: 'status', app: appKey });
      if (!data || !data.ok) {
        throw new Error((data && data.error) || 'Sheet status failed');
      }
      status = {
        pinHash: data.pinHash,
        faceIdEnabled: Boolean(data.faceIdEnabled),
        lockdown: Boolean(data.lockdown),
        fetchedAt: Date.now()
      };
    } else {
      const row = await fetchSheetRowCsv(key, endpointUrl);
      status = {
        pinHash: await computePinHash(key, row.pin),
        faceIdEnabled: row.faceIdEnabled,
        lockdown: row.lockdown,
        fetchedAt: Date.now()
      };
    }
    statusMemoryCache[key] = status;
    return status;
  }

  function evaluateStatus(key, status) {
    if (status.lockdown) {
      clearAppTrust(key);
      return {
        mode: 'LOCKDOWN',
        trusted: false,
        faceIdReady: false,
        faceIdEnabled: false,
        reason: 'LOCKDOWN',
        message: 'Vault locked down by Owner.'
      };
    }

    const saved = readAppToken(key);
    if (!saved || !saved.pinHash) {
      return {
        mode: 'PIN_REQUIRED',
        trusted: false,
        faceIdReady: false,
        faceIdEnabled: status.faceIdEnabled,
        reason: 'NEW_DEVICE',
        message: 'Enter Sheet PIN to bind this device.'
      };
    }

    if (saved.pinHash !== status.pinHash) {
      // Rule 3: Preserve Part A (FACEID_CRED_PREFIX = 1); invalidate only Part B (TOKEN_PREFIX).
      localStorage.removeItem(TOKEN_PREFIX + key);
      return {
        mode: 'PIN_REQUIRED',
        trusted: false,
        faceIdReady: false,
        faceIdEnabled: status.faceIdEnabled,
        reason: 'PIN_CHANGED',
        message: 'Sheet PIN updated. Enter new PIN.'
      };
    }

    const credId = localStorage.getItem(FACEID_CRED_PREFIX + key);
    const supportsWebAuthn = Boolean(global.PublicKeyCredential && navigator.credentials);
    const allowBiometric = isStandalonePwa() && status.faceIdEnabled;
    return {
      mode: 'TRUSTED',
      trusted: true,
      faceIdEnabled: allowBiometric,
      faceIdReady: Boolean(allowBiometric && credId && supportsWebAuthn),
      reason: 'VERIFIED',
      deviceId: saved.deviceId
    };
  }

  async function checkLaunchState(appKey, endpointUrl) {
    const key = appKey.toUpperCase();
    let status;
    try {
      status = await fetchRemoteStatus(appKey, endpointUrl);
    } catch (err) {
      return {
        mode: 'SHEET_ERROR',
        trusted: false,
        faceIdReady: false,
        faceIdEnabled: false,
        reason: 'SHEET_UNREACHABLE',
        message: 'Vault Sheet unreachable (' + err.message + ')'
      };
    }
    return evaluateStatus(key, status);
  }

  // Triggered when Passkey is NOT enrolled yet or caller requests Create/Replace
  async function createPasskeyImmediately(appKey, forceReplace) {
    const key = appKey.toUpperCase();
    // Switch OFF check unless caller explicitly wants Create/Replace
    if (!forceReplace && localStorage.getItem(FACEID_CRED_PREFIX + key)) {
      return true;
    }
    if (!global.PublicKeyCredential || !navigator.credentials) {
      return false;
    }

    try {
      const challenge = new Uint8Array(32);
      global.crypto.getRandomValues(challenge);
      // Deterministic per-app user.id so Apple Keychain replaces the old Passkey in-place on PIN change
      const userId = new TextEncoder().encode('AAZHIAN_PASSKEY_USER_' + key);
      const cred = await navigator.credentials.create({
        publicKey: {
          challenge: challenge,
          rp: { name: 'Aazhian ' + appKey + ' Vault', id: global.location.hostname },
          user: {
            id: userId,
            name: key.toLowerCase() + '@aazhian.com',
            displayName: 'Aazhian ' + appKey
          },
          pubKeyCredParams: [
            { type: 'public-key', alg: -7 },
            { type: 'public-key', alg: -257 }
          ],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            residentKey: 'preferred',
            userVerification: 'required'
          },
          timeout: 60000,
          attestation: 'none'
        }
      });
      if (cred && cred.rawId) {
        const b64 = btoa(String.fromCharCode(...new Uint8Array(cred.rawId)));
        // Accepted -> mark switch OFF permanently for this PIN version!
        localStorage.setItem(FACEID_CRED_PREFIX + key, b64);
        localStorage.removeItem(FACEID_MISSING_FLAG_PREFIX + key);
        return true;
      }
    } catch (_) {}
    return false;
  }

  async function enrollBoundFaceId(appKey, endpointUrl) {
    if (!isStandalonePwa()) return false;
    const key = appKey.toUpperCase();
    if (localStorage.getItem(FACEID_CRED_PREFIX + key)) return true;
    const saved = readAppToken(key);
    if (!saved || !saved.pinHash) return false;
    return createPasskeyImmediately(appKey);
  }

  function saveVerifiedToken(key, deviceId, pinHash) {
    localStorage.setItem(
      TOKEN_PREFIX + key,
      JSON.stringify({
        deviceId: deviceId,
        pinHash: pinHash,
        boundAt: new Date().toISOString()
      })
    );
  }

  // Dedicated Website Auth (no Passkey / WebAuthn — classic Password AutoFill + Google Sheet PIN check)
  async function checkWebsiteSession(appKey, endpointUrl) {
    return checkLaunchState(appKey, endpointUrl);
  }

  async function verifyWebsitePin(appKey, enteredPin, endpointUrl) {
    const key = appKey.toUpperCase();
    const deviceId = getOrCreateDeviceId();
    const cleanPin = String(enteredPin).trim();

    if (isAppsScriptUrl(endpointUrl)) {
      let res;
      try {
        res = await callAppsScript(endpointUrl, {
          action: 'verify',
          app: appKey,
          pin: cleanPin,
          deviceId: deviceId
        });
      } catch (err) {
        return { ok: false, error: 'Cannot reach Vault Sheet (' + err.message + ')' };
      }
      if (!res || !res.ok) {
        return { ok: false, error: (res && res.error) || 'Incorrect PIN. Try again.' };
      }
      saveVerifiedToken(key, deviceId, res.pinHash);
      return { ok: true, deviceId: deviceId };
    }

    let row;
    try {
      row = await fetchSheetRowCsv(key, endpointUrl);
    } catch (err) {
      return { ok: false, error: 'Cannot reach Vault Sheet (' + err.message + ')' };
    }
    if (row.lockdown) {
      clearAppTrust(key);
      return { ok: false, error: 'Vault locked down by Owner.' };
    }
    if (cleanPin !== row.pin) {
      return { ok: false, error: 'Incorrect PIN. Try again.' };
    }
    saveVerifiedToken(key, deviceId, await computePinHash(key, row.pin));
    return { ok: true, deviceId: deviceId };
  }

  async function finalizeVerifiedPin(appKey, deviceId, pinHash, faceIdEnabled, options) {
    const key = appKey.toUpperCase();
    const standalone = isStandalonePwa();
    const recoveryMode = (options && options.recoveryMode) || 'ICON_TRIGGER';

    saveVerifiedToken(key, deviceId, pinHash);

    const hasCred = Boolean(localStorage.getItem(FACEID_CRED_PREFIX + key));
    const shouldPromptPasskey =
      standalone &&
      Boolean(faceIdEnabled) &&
      (!hasCred || recoveryMode === 'ALWAYS_ON_PIN' || Boolean(faceIdRelinkArmed[key]));

    faceIdSessionFails[key] = 0;
    faceIdRelinkArmed[key] = false;
    localStorage.removeItem(FACEID_MISSING_FLAG_PREFIX + key);

    if (shouldPromptPasskey && global.PublicKeyCredential && navigator.credentials) {
      // Rules 1 & 4: Verify PIN first, then offer Passkey Create/Replace; Cancel still opens Door A
      await createPasskeyImmediately(appKey, true);
    }

    return {
      ok: true,
      deviceId: deviceId,
      faceIdEnabled: standalone && Boolean(faceIdEnabled),
      needsFaceIdEnroll: false
    };
  }

  // Dedicated PWA Biometric Vault Auth (PIN-bound in-place Passkey strictly in Standalone PWA; PIN-only in browser)
  async function verifyPinAndBind(appKey, enteredPin, endpointUrl, options) {
    const key = appKey.toUpperCase();
    const deviceId = getOrCreateDeviceId();
    const cleanPin = String(enteredPin).trim();

    if (isAppsScriptUrl(endpointUrl)) {
      let res;
      try {
        res = await callAppsScript(endpointUrl, {
          action: 'verify',
          app: appKey,
          pin: cleanPin,
          deviceId: deviceId
        });
      } catch (err) {
        return { ok: false, error: 'Cannot reach Vault Sheet (' + err.message + ')' };
      }

      if (!res || !res.ok) {
        return { ok: false, error: (res && res.error) || 'Incorrect PIN. Try again.' };
      }

      return finalizeVerifiedPin(appKey, deviceId, res.pinHash, res.faceIdEnabled, options);
    }

    let row;
    try {
      row = await fetchSheetRowCsv(key, endpointUrl);
    } catch (err) {
      return { ok: false, error: 'Cannot reach Vault Sheet (' + err.message + ')' };
    }

    if (row.lockdown) {
      clearAppTrust(key);
      return { ok: false, error: 'Vault locked down by Owner.' };
    }

    if (cleanPin !== row.pin) {
      return { ok: false, error: 'Incorrect PIN. Try again.' };
    }

    return finalizeVerifiedPin(
      appKey,
      deviceId,
      await computePinHash(key, row.pin),
      row.faceIdEnabled,
      options
    );
  }

  function stateBlockError(state) {
    if (state.mode === 'SHEET_ERROR' || state.mode === 'LOCKDOWN') {
      return { ok: false, error: state.message };
    }
    if (state.reason === 'PIN_CHANGED') {
      return { ok: false, invalidated: true, error: 'Sheet PIN updated. Enter new PIN.' };
    }
    if (!state.trusted) {
      return { ok: false, error: 'Enter Sheet PIN first to bind device.' };
    }
    if (!state.faceIdEnabled) {
      return { ok: false, error: 'Face ID disabled in Sheet.' };
    }
    return null;
  }

  function armFaceIdRelink(appKey) {
    const key = appKey.toUpperCase();
    faceIdRelinkArmed[key] = true;
    localStorage.setItem(FACEID_MISSING_FLAG_PREFIX + key, '1');
    return true;
  }

  async function runPasskeyAssertion(key, credId, options) {
    const recoveryMode = (options && options.recoveryMode) || 'ICON_TRIGGER';
    try {
      const challenge = new Uint8Array(32);
      global.crypto.getRandomValues(challenge);
      const rawId = Uint8Array.from(atob(credId), (c) => c.charCodeAt(0));
      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge: challenge,
          rpId: global.location.hostname,
          userVerification: 'required',
          allowCredentials: [
            { type: 'public-key', id: rawId, transports: ['internal'] }
          ],
          timeout: 60000
        }
      });
      if (assertion) {
        faceIdSessionFails[key] = 0;
        faceIdRelinkArmed[key] = false;
        localStorage.removeItem(FACEID_MISSING_FLAG_PREFIX + key);
        return { ok: true };
      }
      return { ok: false, error: 'Face ID not verified. Enter PIN.' };
    } catch (e) {
      faceIdSessionFails[key] = (faceIdSessionFails[key] || 0) + 1;
      const errName = (e && e.name) || '';
      const hardMissing = errName === 'InvalidStateError' || errName === 'NotFoundError';
      if (recoveryMode === 'ICON_TRIGGER' && (hardMissing || faceIdSessionFails[key] >= 2)) {
        armFaceIdRelink(key);
        return { ok: false, error: 'Passkey not found. Enter PIN to re-link.' };
      }
      // Rule 2: Show clear red alert on Door A while preserving Part A = 1
      return { ok: false, error: 'Face ID not verified. Enter PIN.' };
    }
  }

  // Way 1: Single Google Sheet check — reuses fresh statusMemoryCache (<10s) to avoid duplicate round-trip
  async function verifyBoundFaceId(appKey, endpointUrl, options) {
    if (!isStandalonePwa()) {
      return { ok: false, error: 'Face ID works in Installed PWA only. Enter PIN.' };
    }
    const key = appKey.toUpperCase();
    const cached = statusMemoryCache[key];
    const state =
      cached && Date.now() - cached.fetchedAt < 10000
        ? evaluateStatus(key, cached)
        : await checkLaunchState(appKey, endpointUrl);

    const blocked = stateBlockError(state);
    if (blocked) return blocked;

    const credId = localStorage.getItem(FACEID_CRED_PREFIX + key);
    if (!credId || !global.PublicKeyCredential || !navigator.credentials) {
      return { ok: false, error: 'Face ID not enrolled on this device yet. Enter PIN.' };
    }

    return runPasskeyAssertion(key, credId, options);
  }

  // Way 2: Synchronous local readiness check (0ms) + Instant Parallel Face ID & Google Sheet verification
  function hasLocalFaceIdReady(appKey) {
    if (!isStandalonePwa()) return false;
    const key = appKey.toUpperCase();
    const saved = readAppToken(key);
    const credId = localStorage.getItem(FACEID_CRED_PREFIX + key);
    const supportsWebAuthn = Boolean(global.PublicKeyCredential && navigator.credentials);
    return Boolean(saved && saved.pinHash && credId && supportsWebAuthn);
  }

  async function verifyFaceIdFastParallel(appKey, endpointUrl, options) {
    if (!isStandalonePwa()) {
      return { ok: false, error: 'Face ID works in Installed PWA only. Enter PIN.' };
    }
    const key = appKey.toUpperCase();
    const credId = localStorage.getItem(FACEID_CRED_PREFIX + key);
    const saved = readAppToken(key);
    if (!saved || !saved.pinHash || !credId || !global.PublicKeyCredential || !navigator.credentials) {
      const state = await checkLaunchState(appKey, endpointUrl);
      const blocked = stateBlockError(state);
      return blocked || { ok: false, error: 'Face ID not enrolled on this device yet. Enter PIN.' };
    }

    // Launch Face ID biometric prompt + Google Sheet status verification in parallel (0ms wait!)
    const sheetPromise = checkLaunchState(appKey, endpointUrl);
    const bioPromise = runPasskeyAssertion(key, credId, options);
    const [state, bioRes] = await Promise.all([sheetPromise, bioPromise]);

    const blocked = stateBlockError(state);
    if (blocked) return blocked;
    return bioRes;
  }

  global.AazhianVault = {
    checkWebsiteSession: checkWebsiteSession,
    verifyWebsitePin: verifyWebsitePin,
    checkLaunchState: checkLaunchState,
    hasLocalFaceIdReady: hasLocalFaceIdReady,
    verifyPinAndBind: verifyPinAndBind,
    enrollBoundFaceId: enrollBoundFaceId,
    verifyBoundFaceId: verifyBoundFaceId,
    verifyFaceIdFastParallel: verifyFaceIdFastParallel,
    armFaceIdRelink: armFaceIdRelink,
    clearAppTrust: clearAppTrust
  };
})(window);
