const ITERATIONS = 310000;
const BIO_KEY = 'dt_bio_auth';
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function derive(password, salt) {
  const material = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptData(data, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12)),
    key = await derive(password, salt),
    cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(data)));
  return {
    version: 1,
    algorithm: 'AES-GCM-256',
    kdf: 'PBKDF2-SHA-256',
    iterations: ITERATIONS,
    salt: b64(salt),
    iv: b64(iv),
    ciphertext: b64(cipher),
    updatedAt: new Date().toISOString()
  };
}

export async function decryptData(blob, password) {
  try {
    if (!blob || blob.version !== 1) throw Error('Формат хранилища не поддерживается');
    const key = await derive(password, unb64(blob.salt)),
      plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(blob.iv) }, key, unb64(blob.ciphertext));
    return JSON.parse(dec.decode(plain));
  } catch (e) {
    throw new Error('Неверный пароль или данные повреждены');
  }
}

export const hasVault = () => !!localStorage.getItem('dt_vault');
export const readVault = () => JSON.parse(localStorage.getItem('dt_vault') || 'null');
export const writeVault = blob => {
  try {
    localStorage.setItem('dt_vault', JSON.stringify(blob));
  } catch (e) {
    throw new Error('Недостаточно места для сохранения. Сделайте резервную копию и освободите место.');
  }
};

export const hasBiometrics = () => !!localStorage.getItem(BIO_KEY);
export const disableBiometrics = () => localStorage.removeItem(BIO_KEY);

export async function isBiometricsAvailable() {
  if (!window.PublicKeyCredential || !PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) {
    return false;
  }
  return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
}

export async function enableBiometrics(password) {
  if (!(await isBiometricsAvailable())) {
    throw new Error('Биометрия недоступна на этом устройстве или в этом браузере');
  }
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const userId = crypto.getRandomValues(new Uint8Array(16));
  const prfSalt = crypto.getRandomValues(new Uint8Array(32));

  const credential = await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: 'Капитал', id: location.hostname },
      user: { id: userId, name: 'capital-owner', displayName: 'Владелец' },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 }
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred'
      },
      extensions: {
        prf: { eval: { first: prfSalt } }
      }
    }
  });

  const prfResult = credential?.getClientExtensionResults()?.prf?.results?.first;
  if (!prfResult) {
    throw new Error('Браузер или устройство не поддерживают WebAuthn PRF (требуется iOS 18+ или современный браузер)');
  }

  const bioKey = await crypto.subtle.importKey('raw', prfResult, { name: 'AES-GCM' }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipherPwd = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, bioKey, enc.encode(password));

  localStorage.setItem(BIO_KEY, JSON.stringify({
    credId: b64(credential.rawId),
    prfSalt: b64(prfSalt),
    iv: b64(iv),
    cipherPwd: b64(cipherPwd)
  }));
}

export async function unlockWithBiometrics() {
  const raw = localStorage.getItem(BIO_KEY);
  if (!raw) throw new Error('Face ID не настроен');
  const bio = JSON.parse(raw);

  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rpId: location.hostname,
      allowCredentials: [{ type: 'public-key', id: unb64(bio.credId) }],
      userVerification: 'required',
      extensions: {
        prf: { eval: { first: unb64(bio.prfSalt) } }
      }
    }
  });

  const prfResult = assertion?.getClientExtensionResults()?.prf?.results?.first;
  if (!prfResult) {
    throw new Error('Не удалось получить ключ от Face ID');
  }

  const bioKey = await crypto.subtle.importKey('raw', prfResult, { name: 'AES-GCM' }, false, ['decrypt']);
  const plainPwd = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: unb64(bio.iv) },
    bioKey,
    unb64(bio.cipherPwd)
  );

  const password = dec.decode(plainPwd);
  const data = await decryptData(readVault(), password);
  return { data, password };
}