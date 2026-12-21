const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const NID_GOV_CODES = {
  '01': 'القاهرة',
  '02': 'الإسكندرية',
  '03': 'بورسعيد',
  '04': 'السويس',
  '11': 'دمياط',
  '12': 'الدقهلية',
  '13': 'الشرقية',
  '14': 'القليوبية',
  '15': 'كفر الشيخ',
  '16': 'الغربية',
  '17': 'المنوفية',
  '18': 'البحيرة',
  '19': 'الإسماعيلية',
  '21': 'الجيزة',
  '22': 'بني سويف',
  '23': 'الفيوم',
  '24': 'المنيا',
  '25': 'أسيوط',
  '26': 'سوهاج',
  '27': 'قنا',
  '28': 'أسوان',
  '29': 'الأقصر',
  '31': 'البحر الأحمر',
  '32': 'الوادي الجديد',
  '33': 'مطروح',
  '34': 'شمال سيناء',
  '35': 'جنوب سيناء',
  '88': 'خارج مصر'
};

let cachedEncKey = null;
function getEncryptionKey() {
  if (cachedEncKey) return cachedEncKey;
  const raw = (process.env.MESSAGE_ENCRYPTION_KEY || '').trim();
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    cachedEncKey = Buffer.from(raw, 'hex');
  } else {
    const fallbackSeed = raw || process.env.SESSION_SECRET || 'mawadda-dev-fallback-key-change-in-env';
    cachedEncKey = crypto.createHash('sha256').update(fallbackSeed).digest();
  }
  return cachedEncKey;
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const rawPass = String(password || '');

  if (storedHash.includes(':')) {
    const [salt, keyHex] = storedHash.split(':');
    if (!salt || !keyHex) return false;
    try {
      const derivedBuf = crypto.scryptSync(rawPass, salt, 64);
      const keyBuf = Buffer.from(keyHex, 'hex');
      if (derivedBuf.length !== keyBuf.length) return false;
      return crypto.timingSafeEqual(derivedBuf, keyBuf);
    } catch {
      return false;
    }
  }

  // دعم التوافق مع الحسابات القديمة المشفرة بـ SHA-256
  const legacySha = sha256(rawPass);
  return safeEqual(legacySha, storedHash);
}

function encryptText(plainText) {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plainText || ''), 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    cipherText: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64')
  };
}

function decryptText(payload) {
  if (!payload) return '';
  if (typeof payload === 'string') return payload;
  if (!payload.cipherText || !payload.iv || !payload.authTag) return '';
  try {
    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(payload.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(payload.authTag, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(payload.cipherText, 'base64')),
      decipher.final()
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '[تعذر فك تشفير المحتوى — تحقق من MESSAGE_ENCRYPTION_KEY]';
  }
}

function signToken(payloadObj, secret, maxAgeSeconds) {
  const body = {
    ...payloadObj,
    exp: Math.floor(Date.now() / 1000) + maxAgeSeconds
  };
  const b64 = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', String(secret)).update(b64).digest('base64url');
  return `${b64}.${sig}`;
}

function verifySignedToken(token, secret) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [b64, sig] = parts;
  if (!b64 || !sig) return null;
  const expected = crypto.createHmac('sha256', String(secret)).update(b64).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.exp !== 'number') return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseEgyptianNationalId(rawInput) {
  const clean = String(rawInput || '').trim();
  if (!/^[23]\d{13}$/.test(clean)) {
    return { valid: false, error: 'الرقم القومي المصري يجب أن يتكون من 14 رقماً ويبدأ بـ 2 أو 3.' };
  }

  const century = clean[0] === '2' ? 1900 : 2000;
  const yy = Number(clean.slice(1, 3));
  const mm = Number(clean.slice(3, 5));
  const dd = Number(clean.slice(5, 7));
  const year = century + yy;

  const dt = new Date(Date.UTC(year, mm - 1, dd));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== mm - 1 ||
    dt.getUTCDate() !== dd
  ) {
    return { valid: false, error: 'تاريخ الميلاد داخل الرقم القومي غير صحيح.' };
  }

  const now = new Date();
  let age = now.getUTCFullYear() - year;
  const mDiff = now.getUTCMonth() - (mm - 1);
  if (mDiff < 0 || (mDiff === 0 && now.getUTCDate() < dd)) age--;

  if (age < 18 || age > 90) {
    return { valid: false, error: 'يجب أن يكون عمر صاحب الرقم القومي 18 عاماً على الأقل.' };
  }

  const govCode = clean.slice(7, 9);
  const genderDigit = Number(clean[12]);
  const gender = genderDigit % 2 === 1 ? 'ذكر' : 'أنثى';
  const birthDate = `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;

  return {
    valid: true,
    nationalId: clean,
    birthDate,
    age,
    gender,
    governorate: NID_GOV_CODES[govCode] || 'غير محدد',
    last4: clean.slice(-4)
  };
}

function isValidEgyptianMobile(phone) {
  return /^(010|011|012|015)\d{8}$/.test(String(phone || '').trim());
}

function isValidEmail(email) {
  const clean = String(email || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean) && clean.length <= 150;
}

function isValidRealName(rawName) {
  const cleaned = String(rawName || '').trim().replace(/\s+/g, ' ');
  const words = cleaned.split(' ');
  if (words.length < 2) return false;
  const lettersOnlyRegex = /^[\u0621-\u064Aa-zA-Z]{2,}$/;
  for (const w of words) {
    if (!lettersOnlyRegex.test(w)) return false;
    if (/^(.)\1+$/.test(w)) return false;
  }
  return true;
}

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function decodeAndValidateImage(base64Data, maxBytes = 3_500_000) {
  if (!base64Data || typeof base64Data !== 'string') return null;
  const match = base64Data.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\r\n]+)$/i);
  if (!match) return null;

  const buffer = Buffer.from(match[2].replace(/[\r\n]/g, ''), 'base64');
  if (buffer.length < 32 || buffer.length > maxBytes) return null;

  // فحص البصمة الحقيقية للملف (Magic Bytes) لمنع رفع ملفات مزيفة
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { buffer, ext: 'jpg' };
  }
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return { buffer, ext: 'png' };
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { buffer, ext: 'webp' };
  }
  return null;
}

function saveImageFile(base64Data, targetDir, prefix = 'img', maxBytes = 3_500_000) {
  const parsed = decodeAndValidateImage(base64Data, maxBytes);
  if (!parsed) return null;
  if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
  const safePrefix = String(prefix).replace(/[^a-zA-Z0-9_-]/g, '');
  const filename = `${safePrefix}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${parsed.ext}`;
  const fullPath = path.join(targetDir, filename);
  fs.writeFileSync(fullPath, parsed.buffer);
  return filename;
}

function generateOtpCode() {
  return String(crypto.randomInt(100000, 999999));
}

module.exports = {
  safeEqual,
  sha256,
  hashPassword,
  verifyPassword,
  encryptText,
  decryptText,
  signToken,
  verifySignedToken,
  parseEgyptianNationalId,
  isValidEgyptianMobile,
  isValidEmail,
  isValidRealName,
  escapeHtml,
  decodeAndValidateImage,
  saveImageFile,
  generateOtpCode
};