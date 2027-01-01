require('dotenv').config();

const express = require('express');
const helmet = require('helmet');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const db = require('./db/database');
const sec = require('./services/cryptoService');
const { inspectMessage } = require('./services/moderationService');
const {
  QUIZ_CONFIG,
  normalizeQuizPayload,
  calculateSmartMatch
} = require('./services/matchingEngine');
const { GOVERNORATE_CITIES } = require('./data/seedCatalog');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// إعداد إرسال الإيميل عبر Google Apps Script Webhook (HTTPS/443) لتجاوز حجب بورتات SMTP على Railway
async function sendOtpEmail(toEmail, otpCode, userName = 'عضو مودة تك') {
  const webhookUrl = (process.env.GMAIL_WEBHOOK_URL || '').trim();
  if (!webhookUrl || !toEmail) {
    console.warn('⚠️ GMAIL_WEBHOOK_URL or target email is missing.');
    return false;
  }

  const html = `
    <div dir="rtl" style="font-family:Cairo,Arial,sans-serif;padding:24px;border:1px solid #e2e8e4;border-radius:12px;max-width:480px;margin:auto;background:#ffffff;">
      <h2 style="color:#1f4d3f;margin-top:0;">أهلاً بك يا ${userName} في مودة تك</h2>
      <p style="color:#333;font-size:15px;">رمز التحقق الخاص بحسابك هو:</p>
      <div style="letter-spacing:8px;font-size:32px;font-weight:800;color:#c59b5f;background:#f4f7f5;padding:16px;text-align:center;border-radius:10px;margin:18px 0;">
        ${otpCode}
      </div>
      <p style="color:#666;font-size:13px;margin-bottom:0;">هذا الرمز صالح لمدة <strong>10 دقائق</strong>. لا تشاركه مع أي شخص حفاظاً على أمان حسابك.</p>
    </div>
  `;

  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        to: toEmail,
        subject: 'رمز التحقق (OTP) — منصة مودة تك',
        html
      })
    });

    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      console.error('OTP Webhook non-JSON response (status ' + res.status + '):', text.slice(0, 200));
      return false;
    }

    if (!data.ok) {
      console.error('OTP Webhook error:', data.error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('OTP Email send error:', err.message);
    return false;
  }
}

// إعداد إرسال رمز التحقق (OTP) تلقائياً عبر واتساب باستخدام Green-API
async function sendOtpWhatsApp(phone, otpCode, userName = 'عضو مودة تك') {
  const idInstance = (process.env.GREEN_ID_INSTANCE || '').trim();
  const apiToken = (process.env.GREEN_API_TOKEN || '').trim();
  const apiUrl = (process.env.GREEN_API_URL || 'https://7107.api.greenapi.com').trim().replace(/\/+$/, '');

  const cleanDigits = String(phone || '').replace(/\D/g, '');
  if (!cleanDigits) {
    console.warn('⚠️ Target phone is missing for WhatsApp OTP.');
    return { sent: false, error: 'رقم الهاتف غير متوفر.' };
  }

  const intlPhone = cleanDigits.startsWith('20')
    ? cleanDigits
    : cleanDigits.startsWith('0')
      ? `2${cleanDigits}`
      : `20${cleanDigits}`;

  const message =
    `أهلاً بك يا ${userName} في منصة مودة تك 🌿\n` +
    `رمز التحقق (OTP) الخاص بحسابك هو: *${otpCode}*\n` +
    `صالح لمدة 10 دقائق. لا تشاركه مع أي شخص حفاظاً على أمان حسابك.`;

  if (!idInstance || !apiToken) {
    console.warn('⚠️ GREEN_ID_INSTANCE or GREEN_API_TOKEN missing.');
    return { sent: false, error: 'إعدادات Green-API غير مكتملة على Railway.' };
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    const url = `${apiUrl}/waInstance${idInstance}/sendMessage/${apiToken}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chatId: `${intlPhone}@c.us`,
        message
      }),
      signal: controller.signal
    });
    clearTimeout(timeout);

    const rawText = await res.text();
    let data = {};
    try {
      data = JSON.parse(rawText);
    } catch {
      console.error('WhatsApp API non-JSON response (status ' + res.status + '):', rawText.slice(0, 200));
      return { sent: false, error: 'رد غير متوقع من بوابة واتساب.' };
    }

    if (res.ok && data.idMessage) {
      return { sent: true, idMessage: data.idMessage };
    }

    console.error('WhatsApp API error (status ' + res.status + '):', data);
    return { sent: false, error: data.message || 'تعذر إرسال رسالة واتساب.' };
  } catch (err) {
    console.error('WhatsApp OTP send error:', err.message);
    return { sent: false, error: err.message };
  }
}

// لا يوجد باسورد أدمن ثابت داخل الكود — يُقرأ حصرياً من .env
const SESSION_COOKIE = 'mw_session';
const PENDING_REG_COOKIE = 'mw_pending_reg';
const ADMIN_COOKIE = 'mw_admin';
const FREE_DAILY_NEW_CHATS = 3;
const VIP_DEFAULT_AMOUNT = 199;
const VIP_QUARTERLY_AMOUNT = 499;

const STATUS_LABELS = {
  pending: 'قيد المراجعة',
  approved: 'مقبول',
  rejected: 'مرفوض',
  unverified: 'غير موثق',
  open: 'مفتوح',
  resolved: 'تمت المعالجة',
  dismissed: 'مغلق بدون إجراء',
  warned: 'تم التنبيه',
  deleted: 'تم حذف الرسالة',
  confirmed: 'مؤكد',
  completed: 'مكتمل',
  cancelled: 'ملغي',
  contacted: 'تم التواصل',
  error: 'فشل الفحص الآلي (مراجعة يدوية)',
  suspicious: 'مشتبه به (مراجعة يدوية)',
  likely_valid: 'يبدو سليماً (بانتظار اعتماد الإدارة)',
  not_checked: 'لم يُفحص آلياً'
};

const CATEGORY_LABELS = {
  maazoun: 'مأذونون شرعيون معتمدون',
  wedding_hall: 'قاعات أفراح وكتب كتاب',
  furniture: 'تجهيزات وتأثيث ومفروشات',
  event_planner: 'منظمو حفلات',
  photography: 'تصوير وتوثيق مناسبات',
  other: 'خدمات أخرى'
};

const RELATION_LABELS = {
  father: 'الأب',
  brother: 'الأخ',
  uncle: 'العم / الخال',
  mother: 'الأم',
  other: 'ولي أمر معتمد'
};

// توليد مفتاح مؤقت آمن في حال نسيان SESSION_SECRET في بيئة التطوير فقط
const RUNTIME_SESSION_SECRET = (process.env.SESSION_SECRET || '').trim() || (() => {
  console.warn('⚠️ SESSION_SECRET missing in .env — using temporary runtime secret (sessions reset on restart).');
  return crypto.randomBytes(32).toString('hex');
})();
const ADMIN_TOKEN_SECRET = `${RUNTIME_SESSION_SECRET}:admin-panel`;

// ==========================================
// 1. إعدادات Express والأمان العام
// ==========================================
app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'same-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          "'unsafe-inline'",
          'https://cdn.jsdelivr.net',
          'https://translate.google.com',
          'https://translate.googleapis.com'
        ],
        styleSrc: [
          "'self'",
          "'unsafe-inline'",
          'https://fonts.googleapis.com',
          'https://translate.googleapis.com'
        ],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'", 'https://translate.googleapis.com'],
        frameSrc: ["'self'", 'https://meet.jit.si']
      }
    }
  })
);

app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// محلل Cookies بدون مكتبات إضافية
function parseCookies(header) {
  const out = {};
  if (!header || typeof header !== 'string') return out;
  header.split(';').forEach(pair => {
    const idx = pair.indexOf('=');
    if (idx === -1) return;
    const key = pair.slice(0, idx).trim();
    const rawVal = pair.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  });
  return out;
}

app.use((req, res, next) => {
  req.cookies = parseCookies(req.headers.cookie || '');
  next();
});

// Rate Limiting مع تنظيف دوري للذاكرة لمنع تسرب الذاكرة
const rateBuckets = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of rateBuckets.entries()) {
    if (now > entry.resetAt) rateBuckets.delete(key);
  }
}, 10 * 60 * 1000).unref();

function createRateLimiter(maxRequests, windowMs) {
  return (req, res, next) => {
    const key = `${req.ip}:${req.baseUrl}${req.path}`;
    const now = Date.now();
    const current = rateBuckets.get(key);
    if (!current || now > current.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (current.count >= maxRequests) {
      if (req.path.startsWith('/api/')) {
        return res.status(429).json({ error: 'تم تجاوز عدد المحاولات المسموح بها، يرجى الانتظار قليلاً.' });
      }
      return res.status(429).send('تم تجاوز عدد المحاولات المسموح بها، يرجى الانتظار دقيقة ثم إعادة المحاولة.');
    }
    current.count += 1;
    next();
  };
}

const authLimiter = createRateLimiter(20, 10 * 60 * 1000);
const adminLoginLimiter = createRateLimiter(8, 15 * 60 * 1000);
const apiLimiter = createRateLimiter(90, 60 * 1000);
const uploadLimiter = createRateLimiter(12, 10 * 60 * 1000);

function isHttpsRequest(req) {
  return Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https');
}

function setSignedCookie(req, res, name, value, maxAgeSec) {
  res.cookie(name, value, {
    httpOnly: true,
    sameSite: 'lax',
    secure: IS_PROD && isHttpsRequest(req),
    maxAge: maxAgeSec * 1000,
    path: '/'
  });
}

function clearAuthCookie(req, res, name) {
  res.clearCookie(name, {
    httpOnly: true,
    sameSite: 'lax',
    secure: IS_PROD && isHttpsRequest(req),
    path: '/'
  });
}

// ==========================================
// 2. دوال مساعدة للمستخدمين والأمان
// ==========================================
function findUserById(id) {
  const numId = Number(id);
  if (!Number.isInteger(numId) || numId <= 0) return null;
  return db.getAllUsers().find(u => Number(u.id) === numId) || null;
}

function findRegUserById(id) {
  const numId = Number(id);
  return db.state.registeredUsers.find(u => Number(u.id) === numId) || null;
}

function applyUserUpdate(userId, patch) {
  const uid = Number(userId);
  if (!db.state.userOverrides[uid]) db.state.userOverrides[uid] = {};
  Object.assign(db.state.userOverrides[uid], patch);

  const reg = findRegUserById(uid);
  if (reg) {
    Object.assign(reg, patch);
  }
  const updated = findUserById(uid);
  if (updated) db.syncUserToMySQL(updated);
  return updated;
}

function getAuthenticatedUser(req) {
  const token = req.cookies[SESSION_COOKIE];
  const payload = sec.verifySignedToken(token, RUNTIME_SESSION_SECRET);
  if (!payload || !payload.uid) return null;
  const user = findUserById(payload.uid);
  if (!user || user.isBanned) return null;
  return user;
}

function getPendingRegistration(req) {
  if (!db.state.pendingRegistrations) db.state.pendingRegistrations = {};
  const token = req.cookies[PENDING_REG_COOKIE];
  const payload = sec.verifySignedToken(token, RUNTIME_SESSION_SECRET);
  if (!payload || !payload.regKey) return null;
  const entry = db.state.pendingRegistrations[payload.regKey];
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    delete db.state.pendingRegistrations[payload.regKey];
    return null;
  }
  return { regKey: payload.regKey, entry };
}

function isAdminAuthenticated(req) {
  const token = req.cookies[ADMIN_COOKIE];
  const payload = sec.verifySignedToken(token, ADMIN_TOKEN_SECRET);
  return Boolean(payload && payload.role === 'admin');
}

function requireAuth(req, res, next) {
  if (!req.user) {
    if (req.path.startsWith('/api/')) {
      return res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً.' });
    }
    return res.redirect('/login?error=' + encodeURIComponent('يرجى تسجيل الدخول للمتابعة.'));
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.isAdmin) {
    if (req.path.startsWith('/api/')) {
      return res.status(403).json({ error: 'غير مصرح — جلسة الإدارة مطلوبة.' });
    }
    return res.redirect('/admin?err=' + encodeURIComponent('انتهت جلسة الإدارة، يرجى تسجيل الدخول.'));
  }
  next();
}

function hasConversationBetween(idA, idB) {
  const key = db.getConversationKey(idA, idB);
  const msgs = db.state.directMessages[key];
  return Array.isArray(msgs) && msgs.length > 0;
}

function canViewAvatar(targetUser, viewer) {
  if (!targetUser || !targetUser.avatar) return false;
  if (viewer && (viewer.isAdminView || Number(viewer.id) === Number(targetUser.id))) return true;
  const privacy = targetUser.avatarPrivacy || 'matches_only';
  if (privacy === 'all' || privacy === 'public') return true;
  if (privacy === 'hidden') return false;
  if (!viewer) return false;
  if (privacy === 'vip_only') return Boolean(viewer.isVip);
  if (hasConversationBetween(viewer.id, targetUser.id)) return true;
  return calculateSmartMatch(targetUser, viewer).score >= 70;
}

function decryptMsg(msg) {
  if (!msg) return '';
  if (msg.encrypted) return sec.decryptText(msg.encrypted);
  return String(msg.text || '');
}

function buildCityLabel(governorate, city) {
  const gov = String(governorate || '').trim();
  const c = String(city || '').trim();
  if (gov && c) return `${gov} - ${c}`;
  return gov || c || 'القاهرة - مدينة نصر';
}

function extractGovFromCity(cityStr) {
  return String(cityStr || 'غير محدد').split('-')[0].trim() || 'غير محدد';
}

function safeRedirectPath(rawPath, fallback) {
  const p = String(rawPath || '').trim();
  if (!p || !p.startsWith('/') || p.startsWith('//')) return fallback;
  return p;
}

function generateMemberCode() {
  const maxAttempts = 20;
  for (let i = 0; i < maxAttempts; i++) {
    const code = `MW-${crypto.randomInt(1000, 9999)}`;
    const exists = db.getAllUsers().some(u => u.memberCode === code);
    if (!exists) return code;
  }
  return `MW-${Date.now().toString().slice(-5)}`;
}

// حقن البيانات المشتركة داخل جميع قوالب EJS
app.use((req, res, next) => {
  req.user = getAuthenticatedUser(req);
  req.pendingReg = getPendingRegistration(req);
  req.isAdmin = isAdminAuthenticated(req);

  const activeUserForView = req.user || (req.pendingReg ? req.pendingReg.entry.draftUser : null);
  res.locals.currentUser = activeUserForView ? db.sanitizeUserForView(activeUserForView) : null;
  res.locals.isPendingRegistration = Boolean(!req.user && req.pendingReg);
  res.locals.inboxCount = req.user ? db.getInboxCount(req.user.id) : 0;
  res.locals.hasGuardian = Boolean(req.user && db.state.guardians[req.user.id]?.isActive);
  res.locals.isAdminLoggedIn = req.isAdmin;
  res.locals.walletNumber = (process.env.VIP_WALLET_NUMBER || '').trim() || '01XXXXXXXXX';
  res.locals.governorateCities = GOVERNORATE_CITIES;
  res.locals.statusLabels = STATUS_LABELS;
  res.locals.categoryLabels = CATEGORY_LABELS;
  res.locals.relationLabels = RELATION_LABELS;
  res.locals.currentPath = req.path;
  res.locals.dbStatus = db.getDbStatus();
  next();
});

// ==========================================
// 3. تكامل الذكاء الاصطناعي (Groq نصي ديناميكي + Fail-Closed للإيصالات)
// ==========================================
let cachedGroqModel = null;
let cachedGroqModelAt = 0;

function isTextChatGroqModel(modelId) {
  const id = String(modelId || '').trim();
  if (!id) return false;
  return !/orpheus|whisper|tts|guard|vision|safeguard|embed|audio|speech/i.test(id);
}

async function resolveWorkingGroqModel(apiKey) {
  const now = Date.now();
  if (cachedGroqModel && isTextChatGroqModel(cachedGroqModel) && now - cachedGroqModelAt < 60 * 60 * 1000) {
    return cachedGroqModel;
  }

  const envModel = (process.env.GROQ_MODEL || '').trim();
  const preferredModels = [
    isTextChatGroqModel(envModel) ? envModel : '',
    'llama-3.3-70b-versatile',
    'llama-3.1-8b-instant',
    'llama3-70b-8192',
    'llama3-8b-8192',
    'gemma2-9b-it'
  ].filter(Boolean);

  try {
    const res = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` }
    });
    if (res.ok) {
      const json = await res.json();
      const allModels = Array.isArray(json?.data) ? json.data : [];
      const availableTextIds = new Set(
        allModels.map(m => m?.id).filter(id => isTextChatGroqModel(id))
      );

      for (const candidate of preferredModels) {
        if (availableTextIds.has(candidate)) {
          cachedGroqModel = candidate;
          cachedGroqModelAt = now;
          console.log('✅ Selected active Groq text model:', candidate);
          return candidate;
        }
      }

      const fallbackTextModel = allModels.find(m => isTextChatGroqModel(m?.id));
      if (fallbackTextModel?.id) {
        cachedGroqModel = fallbackTextModel.id;
        cachedGroqModelAt = now;
        console.log('✅ Auto-detected active text Groq model:', fallbackTextModel.id);
        return fallbackTextModel.id;
      }
    }
  } catch (err) {
    console.warn('⚠️ Failed to fetch Groq models list:', err.message);
  }

  return preferredModels[0] || 'llama-3.3-70b-versatile';
}

async function callGroqChat(messages, maxTokens = 550) {
  const apiKey = (process.env.GROQ_API_KEY || '').trim();
  if (!apiKey) {
    console.error('❌ GROQ_API_KEY is missing!');
    return null;
  }

  const activeModel = await resolveWorkingGroqModel(apiKey);
  const modelsToTry = [activeModel, 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant']
    .filter((v, idx, arr) => v && isTextChatGroqModel(v) && arr.indexOf(v) === idx);

  for (const model of modelsToTry) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 14000);
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.55,
          max_tokens: maxTokens
        }),
        signal: controller.signal
      });
      clearTimeout(timeout);

      if (!response.ok) {
        const errBody = await response.text();
        console.error(`❌ Groq API error (${model}) [Status ${response.status}]:`, errBody.slice(0, 300));
        if ((response.status === 404 || response.status === 400) && cachedGroqModel === model) {
          cachedGroqModel = null;
          cachedGroqModelAt = 0;
        }
        continue;
      }

      const data = await response.json();
      const text = data?.choices?.[0]?.message?.content;
      if (text) return String(text).trim();
    } catch (err) {
      console.error(`❌ Groq fetch error (${model}):`, err.message);
      continue;
    }
  }
  return null;
}

async function generateDemoUserReply(partner, senderUser, conversationMsgs, latestText) {
  const recentHistory = (conversationMsgs || []).slice(-10).map(m => ({
    role: Number(m.senderId) === Number(partner.id) ? 'assistant' : 'user',
    content: decryptMsg(m)
  }));

  const q = partner.quiz || {};
  const prefs = partner.preferences || {};

  const personaSystem = `أنت تتقمص شخصية "${partner.name}" في محادثة نصية طبيعية وواقعية على منصة مودة تك.
بيانات الشخصية:
- الاسم: ${partner.name}
- النوع: ${partner.gender}
- العمر: ${partner.age} سنة
- المدينة/المحافظة: ${partner.city}
- الوظيفة: ${partner.job}
- التعليم: ${partner.education || 'جامعي'}
- الحالة الاجتماعية: ${partner.maritalStatus || 'أعزب / عزباء'}
- المستوى المادي المذكور: ${partner.incomeTier || 'متوسط'}
- نبذة شخصية: ${partner.bio || ''}
- تفضيلات أسلوب الحياة والأسرة: نمط الحياة (${prefs.lifestyle || 'متوازن'})، الطموح (${prefs.ambition || 'متوسط'})، الطابع الأسري (${prefs.family || 'تقليدي'}).
- ملامح من إجابات التوافق: الالتزام الديني (${q.religiousCommitment || 'متوازن'})، السكن (${q.housing || 'مستقل'})، الموقف من المهر والتكاليف (${q.mahrView || 'متوازن'}).

تعليمات مهمة جداً:
- تكلم بلهجة عربية طبيعية ومهذبة ومحترمة تناسب شخصيتك وخلفيتك.
- تصرف كإنسان حقيقي يتجاوب مع سياق الحديث والأسئلة مباشرة، وتجنب العبارات الآلية أو الإشارة إلى أنك ذكاء اصطناعي أو شخصية تجريبية.
- اجعل الرد مختصراً وطبيعياً (من سطر إلى 4 أسطر غالباً) كرسالة شات حقيقية.`;

  const aiReply = await callGroqChat(
    [
      { role: 'system', content: personaSystem },
      ...recentHistory
    ],
    280
  );

  if (aiReply) return aiReply;
  return `أهلاً بك، شكراً لرسالتك. أنا ${partner.name} من ${partner.city}، يسعدني نتكلم بوضوح واحترام.`;
}

async function verifyTransferReceiptWithAI(base64Image, expectedAmount) {
  const apiKey = (process.env.GROQ_API_KEY || '').trim();
  if (!apiKey) {
    return {
      aiCheckStatus: 'not_checked',
      aiNote: 'مفتاح الفحص الآلي غير مفعّل — الإيصال محوّل للمراجعة اليدوية من الإدارة.'
    };
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'llama-3.2-11b-vision-preview',
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: `افحص صورة إيصال التحويل المالي هذه بدقة. هل تبدو كإيصال تحويل حقيقي بقيمة ${expectedAmount} جنيه مصري؟ أجب بصيغة JSON فقط بدون أي نص آخر: {"looksValid": true/false, "reason": "سبب مختصر بالعربية"}`
              },
              { type: 'image_url', image_url: { url: base64Image } }
            ]
          }
        ],
        temperature: 0.1,
        max_tokens: 180
      }),
      signal: controller.signal
    });
    clearTimeout(timeout);

    if (!response.ok) {
      return {
        aiCheckStatus: 'error',
        aiNote: 'تعذر إتمام الفحص الآلي — تم تحويل الإيصال للمراجعة اليدوية (لم يُقبل تلقائياً).'
      };
    }

    const data = await response.json();
    const raw = String(data?.choices?.[0]?.message?.content || '');
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) {
      return {
        aiCheckStatus: 'error',
        aiNote: 'نتيجة الفحص الآلي غير واضحة — محوّل للمراجعة اليدوية.'
      };
    }
    const parsed = JSON.parse(match[0]);
    if (parsed.looksValid === true) {
      return {
        aiCheckStatus: 'likely_valid',
        aiNote: `تقييم مبدئي إيجابي: ${String(parsed.reason || 'الصورة تبدو كإيصال تحويل').slice(0, 180)} — بانتظار اعتماد الأدمن النهائي.`
      };
    }
    return {
      aiCheckStatus: 'suspicious',
      aiNote: `تنبيه مراجعة: ${String(parsed.reason || 'الصورة غير واضحة أو غير مطابقة للمبلغ').slice(0, 180)}`
    };
  } catch {
    return {
      aiCheckStatus: 'error',
      aiNote: 'حدث خطأ أثناء الفحص الآلي — محوّل للمراجعة اليدوية (Fail-Closed).'
    };
  }
}

// ==========================================
// 4. المسارات العامة والمصادقة (Auth & OTP)
// ==========================================
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    db: db.getDbStatus(),
    uptimeSec: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

app.get('/login', (req, res) => {
  if (req.user) return res.redirect('/');
  res.render('login', {
    tab: req.query.tab === 'register' ? 'register' : 'login',
    error: req.query.error || null,
    msg: req.query.msg || null
  });
});

app.get('/register', (req, res) => res.redirect('/login?tab=register'));

app.post('/login', authLimiter, async (req, res) => {
  const mode = req.body.mode === 'register' ? 'register' : 'login';

  if (mode === 'login') {
    const identifier = String(req.body.identifier || '').trim();
    const password = String(req.body.password || '');

    if (!identifier || !password) {
      return res.redirect('/login?error=' + encodeURIComponent('يرجى إدخال الاسم أو كود العضو وكلمة المرور.'));
    }

    const users = db.getAllUsers();
    const lowerId = identifier.toLowerCase().replace(/\s+/g, ' ');
    const matched = users.find(
      u =>
        (u.memberCode && String(u.memberCode).trim().toLowerCase() === lowerId) ||
        (u.name && String(u.name).trim().replace(/\s+/g, ' ').toLowerCase() === lowerId)
    );

    if (!matched || !matched.passwordHash || !sec.verifyPassword(password, matched.passwordHash)) {
      return res.redirect('/login?error=' + encodeURIComponent('بيانات الدخول غير صحيحة.'));
    }
    if (matched.isBanned) {
      return res.redirect('/login?error=' + encodeURIComponent('تم تعليق هذا الحساب لمخالفة سياسات المنصة.'));
    }

    if (!String(matched.passwordHash).includes(':')) {
      const reg = findRegUserById(matched.id);
      if (reg) {
        reg.passwordHash = sec.hashPassword(password);
        db.saveDatabase();
      }
    }

    clearAuthCookie(req, res, PENDING_REG_COOKIE);
    const token = sec.signToken({ uid: matched.id }, RUNTIME_SESSION_SECRET, 7 * 86400);
    setSignedCookie(req, res, SESSION_COOKIE, token, 7 * 86400);
    db.logUserLogin(matched, req.ip, 'login');
    return res.redirect('/');
  }

  // مسار التسجيل الجديد (لا يُحفظ على السيستم أو يسجل دخول إلا بعد إتمام التسجيل وتأكيد OTP)
  const name = String(req.body.name || '').trim().replace(/\s+/g, ' ');
  const email = String(req.body.email || '').trim().toLowerCase();
  const phone = String(req.body.phone || '').trim();
  const password = String(req.body.password || '');
  const confirmPassword = String(req.body.confirmPassword || '');
  const gender = req.body.gender === 'أنثى' ? 'أنثى' : 'ذكر';
  const age = Number(req.body.age);
  const governorate = String(req.body.governorate || '').trim();
  const city = String(req.body.city || '').trim();
  const job = String(req.body.job || '').trim().slice(0, 100);
  const education = String(req.body.education || 'جامعي').trim().slice(0, 80);
  const maritalStatus = String(req.body.maritalStatus || 'أعزب / عزباء').trim().slice(0, 60);
  const incomeTier = String(req.body.incomeTier || 'متوسط').trim().slice(0, 40);
  const bio = String(req.body.bio || '').trim().slice(0, 600);
  const lifestyle = String(req.body.lifestyle || 'متوازن').trim();
  const ambition = String(req.body.ambition || 'متوسط').trim();
  const family = String(req.body.family || 'تقليدي').trim();
  const avatarBase64 = String(req.body.avatarBase64 || '');

  if (req.body.confirmPassword !== undefined && password !== confirmPassword) {
    return res.redirect('/login?tab=register&error=' + encodeURIComponent('كلمتا المرور غير متطابقتين.'));
  }
  if (!sec.isValidRealName(name)) {
    return res.redirect('/login?tab=register&error=' + encodeURIComponent('يرجى إدخال اسم ثنائي حقيقي على الأقل بحروف صحيحة.'));
  }
  if (!sec.isValidEmail(email)) {
    return res.redirect('/login?tab=register&error=' + encodeURIComponent('يرجى إدخال بريد إلكتروني صحيح.'));
  }
  if (!sec.isValidEgyptianMobile(phone)) {
    return res.redirect('/login?tab=register&error=' + encodeURIComponent('يرجى إدخال رقم موبايل مصري صحيح (11 رقم يبدأ بـ 010/011/012/015).'));
  }
  if (password.length < 8) {
    return res.redirect('/login?tab=register&error=' + encodeURIComponent('كلمة المرور يجب أن تكون 8 أحرف على الأقل.'));
  }
  if (!Number.isInteger(age) || age < 18 || age > 75) {
    return res.redirect('/login?tab=register&error=' + encodeURIComponent('يجب أن يكون العمر بين 18 و75 عاماً.'));
  }
  if (!GOVERNORATE_CITIES[governorate]) {
    return res.redirect('/login?tab=register&error=' + encodeURIComponent('يرجى اختيار محافظة صحيحة.'));
  }

  const allUsers = db.getAllUsers();
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedPhone = phone.trim();

  const dupEmailUser = allUsers.find(
    u => u.email && String(u.email).trim().toLowerCase() === normalizedEmail
  );
  if (dupEmailUser) {
    return res.redirect(
      '/login?tab=register&error=' +
        encodeURIComponent(`البريد الإلكتروني مسجل بالفعل (${dupEmailUser.memberCode} - ${dupEmailUser.name}).`)
    );
  }

  const dupPhoneUser = allUsers.find(
    u => u.phone && String(u.phone).trim() === normalizedPhone
  );
  if (dupPhoneUser) {
    return res.redirect(
      '/login?tab=register&error=' +
        encodeURIComponent(`رقم الموبايل مسجل بالفعل (${dupPhoneUser.memberCode} - ${dupPhoneUser.name}).`)
    );
  }

  let avatarPath = null;
  if (avatarBase64.startsWith('data:image/')) {
    const savedFile = sec.saveImageFile(avatarBase64, db.AVATARS_DIR, 'avatar', 2_500_000);
    if (savedFile) avatarPath = `/uploads/avatars/${savedFile}`;
  }

  const memberCode = generateMemberCode();
  const draftUser = {
    id: 0,
    memberCode,
    name,
    email: normalizedEmail,
    phone: normalizedPhone,
    passwordHash: sec.hashPassword(password),
    gender,
    age,
    city: buildCityLabel(governorate, city || GOVERNORATE_CITIES[governorate][0]),
    job: job || 'غير محدد',
    education,
    maritalStatus,
    incomeTier,
    bio: bio || 'عضو جديد يبحث عن شريك حياة جاد لبناء أسرة مستقرة.',
    avatar: avatarPath,
    avatarPrivacy: 'matches_only',
    preferences: { lifestyle, ambition, family },
    verified: false,
    emailVerified: false,
    phoneVerified: false,
    kycStatus: 'unverified',
    isVip: false,
    isBanned: false,
    isRealUser: true,
    blockedUsers: [],
    dailyChats: { date: new Date().toISOString().slice(0, 10), targets: [] },
    profileViews: 0,
    createdAt: new Date().toISOString()
  };

  if (!db.state.pendingRegistrations) db.state.pendingRegistrations = {};
  const regKey = crypto.randomBytes(16).toString('hex');
  const otpCode = sec.generateOtpCode();

  db.state.pendingRegistrations[regKey] = {
    draftUser,
    otp: {
      codeHash: sec.sha256(otpCode),
      expiresAt: Date.now() + 10 * 60 * 1000,
      attempts: 0
    },
    expiresAt: Date.now() + 30 * 60 * 1000
  };

  Promise.allSettled([
    sendOtpEmail(normalizedEmail, otpCode, name),
    sendOtpWhatsApp(normalizedPhone, otpCode, name)
  ]).catch(err => console.error('Background OTP delivery error:', err.message));

  db.saveDatabase();

  const pendingToken = sec.signToken({ regKey }, RUNTIME_SESSION_SECRET, 1800);
  setSignedCookie(req, res, PENDING_REG_COOKIE, pendingToken, 1800);
  return res.redirect('/kyc?pending=1&code=' + encodeURIComponent(memberCode));
});

app.post('/logout', (req, res) => {
  clearAuthCookie(req, res, SESSION_COOKIE);
  clearAuthCookie(req, res, PENDING_REG_COOKIE);
  res.redirect('/login');
});

app.get('/logout', (req, res) => {
  clearAuthCookie(req, res, SESSION_COOKIE);
  clearAuthCookie(req, res, PENDING_REG_COOKIE);
  res.redirect('/login');
});

app.post('/api/otp/request', authLimiter, async (req, res) => {
  if (!req.user && !req.pendingReg) {
    return res.status(401).json({ ok: false, error: 'يرجى بدء التسجيل أو تسجيل الدخول أولاً.' });
  }

  const rawChannel = String(req.body.channel || 'whatsapp').toLowerCase();
  const channel = ['email', 'whatsapp', 'phone'].includes(rawChannel) ? rawChannel : 'whatsapp';
  const code = sec.generateOtpCode();

  const targetName = req.user ? req.user.name : req.pendingReg.entry.draftUser.name;
  const targetEmail = req.user ? req.user.email : req.pendingReg.entry.draftUser.email;
  const targetPhone = req.user ? req.user.phone : req.pendingReg.entry.draftUser.phone;

  let emailSent = false;
  let waSent = false;
  let waError = null;

  if (channel === 'email') {
    emailSent = await sendOtpEmail(targetEmail, code, targetName);
  } else {
    const waRes = await sendOtpWhatsApp(targetPhone, code, targetName);
    waSent = Boolean(waRes?.sent);
    waError = waRes?.error || null;
  }

  const otpRecord = {
    codeHash: sec.sha256(code),
    expiresAt: Date.now() + 10 * 60 * 1000,
    attempts: 0
  };

  if (req.user) {
    db.state.otpCodes[req.user.id] = otpRecord;
  } else if (req.pendingReg) {
    req.pendingReg.entry.otp = otpRecord;
  }
  db.saveDatabase();

  if (channel === 'email') {
    return res.json({
      ok: emailSent,
      emailSent,
      message: emailSent
        ? `تم إرسال رمز تحقق جديد إلى بريدك الإلكتروني: ${targetEmail}`
        : 'تعذر الإرسال عبر البريد الإلكتروني حالياً، يرجى التحقق من إعدادات الإرسال والمحاولة مرة أخرى.'
    });
  }

  return res.json({
    ok: waSent,
    whatsappSent: waSent,
    message: waSent
      ? `تم إرسال رمز التحقق تلقائياً عبر واتساب إلى الرقم: ${targetPhone}`
      : `تعذر الإرسال التلقائي عبر واتساب (${waError || 'يرجى التحقق من إعدادات بوابة واتساب'}).`
  });
});

app.post('/api/otp/verify', authLimiter, (req, res) => {
  if (!req.user && !req.pendingReg) {
    return res.status(401).json({ ok: false, error: 'انتهت جلسة التسجيل أو الدخول، يرجى المحاولة مرة أخرى.' });
  }

  const entered = String(req.body.code || '').trim();
  const record = req.user ? db.state.otpCodes[req.user.id] : req.pendingReg.entry.otp;

  if (!record || Date.now() > record.expiresAt) {
    return res.status(400).json({ ok: false, error: 'انتهت صلاحية الرمز أو لم يُطلب بعد. اضغط إعادة إرسال.' });
  }
  if (record.attempts >= 5) {
    return res.status(429).json({ ok: false, error: 'تجاوزت الحد الأقصى للمحاولات. اطلب رمزاً جديداً.' });
  }
  record.attempts += 1;
  if (!sec.safeEqual(sec.sha256(entered), record.codeHash)) {
    db.saveDatabase();
    return res.status(400).json({ ok: false, error: 'رمز التحقق غير صحيح.' });
  }

  if (req.user) {
    delete db.state.otpCodes[req.user.id];
    applyUserUpdate(req.user.id, { emailVerified: true, phoneVerified: true });
    db.saveDatabase();
    return res.json({ ok: true, message: 'تم تأكيد رمز التحقق بنجاح!' });
  }

  // إتمام التسجيل وحفظ الحساب على السيستم بعد تأكيد OTP بنجاح
  const draft = { ...req.pendingReg.entry.draftUser };
  const allUsers = db.getAllUsers();
  const dupEmail = allUsers.find(u => u.email && String(u.email).trim().toLowerCase() === draft.email);
  const dupPhone = allUsers.find(u => u.phone && String(u.phone) === draft.phone);
  if (dupEmail || dupPhone) {
    delete db.state.pendingRegistrations[req.pendingReg.regKey];
    clearAuthCookie(req, res, PENDING_REG_COOKIE);
    db.saveDatabase();
    return res.status(400).json({ ok: false, error: 'تم تسجيل هذا البريد أو الهاتف مسبقاً.' });
  }

  const newId = db.nextId('userId');
  const finalizedUser = {
    ...draft,
    id: newId,
    emailVerified: true,
    phoneVerified: true,
    profileViews: 1,
    createdAt: new Date().toISOString()
  };

  db.state.registeredUsers.unshift(finalizedUser);
  db.state.userOverrides[newId] = {
    verified: false,
    emailVerified: true,
    phoneVerified: true,
    kycStatus: 'unverified',
    isVip: false,
    isBanned: false
  };
  delete db.state.pendingRegistrations[req.pendingReg.regKey];
  db.saveDatabase();
  db.syncUserToMySQL(finalizedUser);
  db.logUserLogin(finalizedUser, req.ip, 'register');

  clearAuthCookie(req, res, PENDING_REG_COOKIE);
  const sessionToken = sec.signToken({ uid: newId }, RUNTIME_SESSION_SECRET, 7 * 86400);
  setSignedCookie(req, res, SESSION_COOKIE, sessionToken, 7 * 86400);

  return res.json({
    ok: true,
    message: 'تم إتمام التسجيل وتأكيد الحساب بنجاح! جاري تحويلك...',
    redirectTo: '/kyc?welcome=1&code=' + encodeURIComponent(finalizedUser.memberCode)
  });
});

// ==========================================
// 5. الرئيسية والبحث والفلاتر المتقدمة (/)
// ==========================================
app.get('/', (req, res) => {
  if (!req.user) {
    return res.redirect('/login');
  }

  const viewer = req.user;
  const allUsers = db.getAllUsers().filter(u => !u.isBanned);

  const filters = {
    q: String(req.query.q || '').trim(),
    governorate: String(req.query.governorate || '').trim(),
    city: String(req.query.city || '').trim(),
    minAge: Number(req.query.minAge) || 0,
    maxAge: Number(req.query.maxAge) || 0,
    education: String(req.query.education || '').trim(),
    maritalStatus: String(req.query.maritalStatus || '').trim(),
    incomeTier: String(req.query.incomeTier || '').trim(),
    verifiedOnly: req.query.verifiedOnly === '1',
    minMatch: Number(req.query.minMatch) || 0,
    sort: String(req.query.sort || 'match')
  };

  let candidates = allUsers.filter(u => {
    if (viewer && Number(u.id) === Number(viewer.id)) return false;
    if (viewer && u.gender === viewer.gender) return false;
    if (viewer && db.isBlockedBetween(viewer, u)) return false;
    return true;
  });

  let enriched = candidates.map(u => {
    const match = calculateSmartMatch(u, viewer);
    const showAvatar = canViewAvatar(u, viewer);
    return {
      ...db.sanitizeUserForView(u),
      showAvatar,
      matchScore: match.score,
      matchSummary: match.summary,
      matchBreakdown: match.breakdown
    };
  });

  if (filters.q) {
    const ql = filters.q.toLowerCase();
    enriched = enriched.filter(
      u =>
        u.name.toLowerCase().includes(ql) ||
        String(u.city || '').toLowerCase().includes(ql) ||
        String(u.job || '').toLowerCase().includes(ql) ||
        String(u.memberCode || '').toLowerCase().includes(ql)
    );
  }
  if (filters.governorate) {
    enriched = enriched.filter(u => extractGovFromCity(u.city) === filters.governorate);
  }
  if (filters.city) {
    enriched = enriched.filter(u => String(u.city || '').includes(filters.city));
  }
  if (filters.minAge > 0) enriched = enriched.filter(u => Number(u.age) >= filters.minAge);
  if (filters.maxAge > 0) enriched = enriched.filter(u => Number(u.age) <= filters.maxAge);
  if (filters.education) enriched = enriched.filter(u => String(u.education || '') === filters.education);
  if (filters.maritalStatus) enriched = enriched.filter(u => String(u.maritalStatus || '') === filters.maritalStatus);
  if (filters.incomeTier) enriched = enriched.filter(u => String(u.incomeTier || '') === filters.incomeTier);
  if (filters.verifiedOnly) enriched = enriched.filter(u => Boolean(u.verified));
  if (filters.minMatch > 0) enriched = enriched.filter(u => u.matchScore >= filters.minMatch);

  if (filters.sort === 'age_asc') enriched.sort((a, b) => a.age - b.age);
  else if (filters.sort === 'age_desc') enriched.sort((a, b) => b.age - a.age);
  else if (filters.sort === 'newest') enriched.sort((a, b) => b.id - a.id);
  else enriched.sort((a, b) => b.matchScore - a.matchScore || (b.verified ? 1 : 0) - (a.verified ? 1 : 0));

  const stats = {
    totalMembers: allUsers.length,
    verifiedCount: allUsers.filter(u => u.verified).length,
    counselorsCount: db.state.counselors.filter(c => c.isActive).length,
    providersCount: db.state.serviceProviders.filter(p => p.isActive).length
  };

  res.render('index', {
    users: enriched,
    filters,
    stats,
    openBot: req.query.openBot === '1'
  });
});

// ==========================================
// 6. اختبار التوافق الذكي (4 محاور بأوزان 100%)
// ==========================================
app.get('/quiz', requireAuth, (req, res) => {
  res.render('quiz', {
    quizConfig: QUIZ_CONFIG,
    answers: req.user.quiz || {},
    saved: req.query.saved === '1'
  });
});

app.post('/quiz', requireAuth, (req, res) => {
  const normalized = normalizeQuizPayload(req.body, req.user);
  const reg = findRegUserById(req.user.id);
  if (reg) {
    reg.quiz = normalized;
  } else {
    if (!db.state.userOverrides[req.user.id]) db.state.userOverrides[req.user.id] = {};
    db.state.userOverrides[req.user.id].quiz = normalized;
  }
  db.saveDatabase();
  res.redirect('/profile/' + req.user.id + '?quiz=saved');
});

// ==========================================
// 7. البروفايل، تعديل البيانات، الحظر، والبلاغات
// ==========================================
app.get('/profile/:id', (req, res) => {
  const target = findUserById(req.params.id);
  if (!target) {
    return res.status(404).send('لم يتم العثور على هذا العضو.');
  }

  const isOwner = Boolean(req.user && Number(req.user.id) === Number(target.id));
  if (target.isBanned && !req.isAdmin && !isOwner) {
    return res.status(403).send('هذا الحساب موقوف حالياً.');
  }

  if (req.user && !isOwner) {
    const newViews = (Number(target.profileViews) || 0) + 1;
    applyUserUpdate(target.id, { profileViews: newViews });
    target.profileViews = newViews;
    db.saveDatabase();
  }

  const match = calculateSmartMatch(target, req.user);
  const showAvatar = canViewAvatar(target, req.user);
  const viewerBlocks = req.user ? (req.user.blockedUsers || []) : [];
  const isBlockedByMe = viewerBlocks.includes(Number(target.id));

  let blockedProfiles = [];
  let myKyc = null;
  let myGuardian = null;
  let myCounselingBookings = [];
  let myServiceBookings = [];

  if (isOwner) {
    blockedProfiles = viewerBlocks
      .map(id => findUserById(id))
      .filter(Boolean)
      .map(u => db.sanitizeUserForView(u));

    myKyc = db.state.kycRequests
      .filter(k => Number(k.userId) === Number(target.id))
      .sort((a, b) => b.id - a.id)[0] || null;

    myGuardian = db.state.guardians[target.id] || null;

    myCounselingBookings = db.state.counselingBookings
      .filter(b => Number(b.userId) === Number(target.id))
      .map(b => ({
        ...b,
        counselor: db.state.counselors.find(c => Number(c.id) === Number(b.counselorId)) || null,
        slot: db.state.counselorSlots.find(s => Number(s.id) === Number(b.slotId)) || null
      }))
      .sort((a, b) => b.id - a.id);

    myServiceBookings = db.state.serviceBookings
      .filter(b => Number(b.userId) === Number(target.id))
      .map(b => ({
        ...b,
        provider: db.state.serviceProviders.find(p => Number(p.id) === Number(b.providerId)) || null
      }))
      .sort((a, b) => b.id - a.id);
  }

  const govParts = String(target.city || 'القاهرة - مدينة نصر').split('-');
  res.render('profile', {
    profile: db.sanitizeUserForView(target),
    profileGov: (govParts[0] || '').trim(),
    profileCity: (govParts[1] || '').trim(),
    showAvatar,
    isOwner,
    isBlockedByMe,
    match,
    blockedProfiles,
    myKyc,
    myGuardian,
    myCounselingBookings,
    myServiceBookings,
    guardianActive: Boolean(db.state.guardians[target.id]?.isActive && db.state.guardians[target.id]?.requireGuardianInChat),
    msg: req.query.msg || null,
    reported: req.query.reported === '1',
    quizSaved: req.query.quiz === 'saved'
  });
});

app.post('/profile/update', requireAuth, uploadLimiter, (req, res) => {
  const reg = findRegUserById(req.user.id);
  const job = String(req.body.job || '').trim().slice(0, 100);
  const education = String(req.body.education || 'جامعي').trim().slice(0, 80);
  const maritalStatus = String(req.body.maritalStatus || 'أعزب / عزباء').trim().slice(0, 60);
  const incomeTier = String(req.body.incomeTier || 'متوسط').trim().slice(0, 40);
  const bio = String(req.body.bio || '').trim().slice(0, 600);
  const governorate = String(req.body.governorate || '').trim();
  const city = String(req.body.city || '').trim();
  const avatarPrivacy = ['public', 'matches_only', 'vip_only', 'hidden'].includes(req.body.avatarPrivacy)
    ? req.body.avatarPrivacy
    : 'matches_only';
  const preferences = {
    lifestyle: String(req.body.lifestyle || req.user.preferences?.lifestyle || 'متوازن'),
    ambition: String(req.body.ambition || req.user.preferences?.ambition || 'متوسط'),
    family: String(req.body.family || req.user.preferences?.family || 'تقليدي')
  };

  const patch = { job, education, maritalStatus, incomeTier, bio, avatarPrivacy, preferences };
  if (governorate && GOVERNORATE_CITIES[governorate]) {
    patch.city = buildCityLabel(governorate, city || GOVERNORATE_CITIES[governorate][0]);
  }

  const avatarBase64 = String(req.body.avatarBase64 || '');
  if (avatarBase64.startsWith('data:image/')) {
    const saved = sec.saveImageFile(avatarBase64, db.AVATARS_DIR, `u${req.user.id}`, 2_500_000);
    if (saved) {
      if (req.user.avatar && req.user.avatar.startsWith('/uploads/avatars/')) {
        const oldPath = path.join(db.AVATARS_DIR, path.basename(req.user.avatar));
        if (fs.existsSync(oldPath)) try { fs.unlinkSync(oldPath); } catch {}
      }
      patch.avatar = `/uploads/avatars/${saved}`;
    }
  }

  if (reg) Object.assign(reg, patch);
  applyUserUpdate(req.user.id, patch);
  db.saveDatabase();
  res.redirect('/profile/' + req.user.id + '?msg=' + encodeURIComponent('تم تحديث بيانات ملفك الشخصي بنجاح.'));
});

app.post('/profile/:id/block', requireAuth, (req, res) => {
  const targetId = Number(req.params.id);
  if (!Number.isInteger(targetId) || targetId === Number(req.user.id)) {
    return res.redirect('/profile/' + req.user.id);
  }
  const reg = findRegUserById(req.user.id);
  if (!reg) {
    return res.redirect('/profile/' + targetId);
  }
  if (!Array.isArray(reg.blockedUsers)) reg.blockedUsers = [];
  const action = req.body.action === 'unblock' ? 'unblock' : 'block';

  if (action === 'unblock') {
    reg.blockedUsers = reg.blockedUsers.filter(id => Number(id) !== targetId);
  } else if (!reg.blockedUsers.includes(targetId)) {
    reg.blockedUsers.push(targetId);
  }
  db.saveDatabase();

  const returnTo = safeRedirectPath(req.body.returnTo, '/profile/' + targetId);
  res.redirect(returnTo);
});

app.post('/profile/:id/report', requireAuth, (req, res) => {
  const targetId = Number(req.params.id);
  const target = findUserById(targetId);
  if (!target || Number(target.id) === Number(req.user.id)) {
    return res.redirect('/');
  }
  const reason = String(req.body.reason || 'سلوك غير لائق').trim().slice(0, 120);
  const details = String(req.body.details || '').trim().slice(0, 500);

  const report = {
    id: db.nextId('reportId'),
    reporterId: req.user.id,
    reporterName: req.user.name,
    targetId,
    targetName: target.name,
    reason,
    details,
    status: 'open',
    createdAt: new Date().toLocaleString('ar-EG'),
    isoDate: new Date().toISOString()
  };
  db.state.userReports.unshift(report);
  db.saveDatabase();
  db.syncReportToMySQL(report);
  res.redirect('/profile/' + targetId + '?reported=1');
});

// ==========================================
// 8. توثيق الهوية الرسمي (KYC + الرقم القومي + OTP)
// ==========================================
app.get('/kyc', (req, res) => {
  if (!req.user && !req.pendingReg) {
    return res.redirect('/login?error=' + encodeURIComponent('يرجى تسجيل الدخول أو إتمام خطوات التسجيل أولاً.'));
  }

  const activeUser = req.user || req.pendingReg.entry.draftUser;
  const latestKyc = req.user
    ? db.state.kycRequests
        .filter(k => Number(k.userId) === Number(req.user.id))
        .sort((a, b) => b.id - a.id)[0] || null
    : null;

  res.render('kyc', {
    activeUser,
    isPendingStep: Boolean(!req.user && req.pendingReg),
    latestKyc,
    welcome: req.query.welcome === '1',
    pendingStep: req.query.pending === '1',
    newCode: req.query.code || activeUser.memberCode || null,
    submitted: req.query.submitted === '1',
    error: req.query.error || null
  });
});

app.post('/kyc', requireAuth, uploadLimiter, (req, res) => {
  const rawNid = String(req.body.nationalId || '').trim();
  const parsedNid = sec.parseEgyptianNationalId(rawNid);
  if (!parsedNid.valid) {
    return res.redirect('/kyc?error=' + encodeURIComponent(parsedNid.error));
  }

  const nidHash = sec.sha256(parsedNid.nationalId);
  const duplicate = db.state.kycRequests.find(
    k => k.nationalIdHash === nidHash && Number(k.userId) !== Number(req.user.id) && k.status !== 'rejected'
  );
  if (duplicate) {
    return res.redirect('/kyc?error=' + encodeURIComponent('هذا الرقم القومي مرتبط بحساب آخر بالفعل لمنع الحسابات المكررة أو الوهمية.'));
  }

  const idFrontFile = sec.saveImageFile(req.body.idFrontBase64, db.PRIVATE_KYC_DIR, `nid_front_u${req.user.id}`, 4_000_000);
  const idBackFile = sec.saveImageFile(req.body.idBackBase64, db.PRIVATE_KYC_DIR, `nid_back_u${req.user.id}`, 4_000_000);
  if (!idFrontFile || !idBackFile) {
    return res.redirect('/kyc?error=' + encodeURIComponent('يرجى رفع صورتين واضحتين (JPG/PNG/WEBP) لوجه وظهر البطاقة الشخصية.'));
  }

  const medicalFile = req.body.medicalBase64
    ? sec.saveImageFile(req.body.medicalBase64, db.PRIVATE_KYC_DIR, `med_u${req.user.id}`, 4_000_000)
    : null;
  const criminalFile = req.body.criminalBase64
    ? sec.saveImageFile(req.body.criminalBase64, db.PRIVATE_KYC_DIR, `crim_u${req.user.id}`, 4_000_000)
    : null;

  const kycItem = {
    id: db.nextId('kycId'),
    userId: req.user.id,
    userName: req.user.name,
    memberCode: req.user.memberCode,
    nationalIdHash: nidHash,
    nationalIdEnc: sec.encryptText(parsedNid.nationalId),
    nationalIdLast4: parsedNid.last4,
    extractedBirthDate: parsedNid.birthDate,
    extractedAge: parsedNid.age,
    extractedGender: parsedNid.gender,
    extractedGov: parsedNid.governorate,
    idFrontFile,
    idBackFile,
    medicalFile,
    criminalFile,
    status: 'pending',
    adminNotes: '',
    submittedAt: new Date().toLocaleString('ar-EG'),
    isoDate: new Date().toISOString()
  };

  db.state.kycRequests.unshift(kycItem);
  applyUserUpdate(req.user.id, { verified: false, kycStatus: 'pending' });
  db.saveDatabase();
  db.syncKycToMySQL(kycItem);

  res.redirect('/kyc?submitted=1');
});

app.get('/private/kyc/:file', (req, res) => {
  const safeName = path.basename(String(req.params.file || ''));
  if (!safeName || safeName.includes('..')) return res.status(400).send('اسم ملف غير صالح.');

  const allowed = req.isAdmin || (req.user && db.state.kycRequests.some(
    k =>
      Number(k.userId) === Number(req.user.id) &&
      [k.idFrontFile, k.idBackFile, k.medicalFile, k.criminalFile].includes(safeName)
  ));
  if (!allowed) return res.status(403).send('غير مصرح بعرض هذا المستند السري.');

  const fullPath = path.join(db.PRIVATE_KYC_DIR, safeName);
  if (!fullPath.startsWith(db.PRIVATE_KYC_DIR + path.sep) || !fs.existsSync(fullPath)) {
    return res.status(404).send('المستند غير موجود.');
  }
  res.sendFile(fullPath);
});

app.get('/private/receipts/:file', (req, res) => {
  const safeName = path.basename(String(req.params.file || ''));
  if (!safeName || safeName.includes('..')) return res.status(400).send('اسم ملف غير صالح.');

  const allowed = req.isAdmin || (req.user && db.state.vipRequests.some(
    v => Number(v.userId) === Number(req.user.id) && v.receiptFile === safeName
  ));
  if (!allowed) return res.status(403).send('غير مصرح بعرض هذا الإيصال.');

  const fullPath = path.join(db.PRIVATE_RECEIPTS_DIR, safeName);
  if (!fullPath.startsWith(db.PRIVATE_RECEIPTS_DIR + path.sep) || !fs.existsSync(fullPath)) {
    return res.status(404).send('الإيصال غير موجود.');
  }
  res.sendFile(fullPath);
});

// ==========================================
// 9. الإشراف العائلي (وضع ولي الأمر)
// ==========================================
app.get('/guardian', (req, res) => {
  const myGuardian = req.user ? (db.state.guardians[req.user.id] || null) : null;
  res.render('guardian', {
    myGuardian,
    portalReport: null,
    newAccessCode: req.query.newCode || null,
    msg: req.query.msg || null,
    error: req.query.error || null
  });
});

app.post('/guardian', requireAuth, (req, res) => {
  const guardianName = String(req.body.guardianName || '').trim().slice(0, 120);
  const relation = Object.keys(RELATION_LABELS).includes(req.body.relation) ? req.body.relation : 'father';
  const guardianPhone = String(req.body.guardianPhone || '').trim();
  const requireGuardianInChat = req.body.requireGuardianInChat === 'on' || req.body.requireGuardianInChat === '1';

  if (!sec.isValidRealName(guardianName)) {
    return res.redirect('/guardian?error=' + encodeURIComponent('يرجى إدخال اسم ولي الأمر الثنائي على الأقل.'));
  }
  if (!sec.isValidEgyptianMobile(guardianPhone)) {
    return res.redirect('/guardian?error=' + encodeURIComponent('يرجى إدخال رقم موبايل مصري صحيح لولي الأمر.'));
  }

  const accessCode = crypto.randomBytes(3).toString('hex').toUpperCase();
  db.state.guardians[req.user.id] = {
    guardianName,
    relation,
    guardianPhone,
    accessCodeHash: sec.hashPassword(accessCode),
    requireGuardianInChat,
    isActive: true,
    updatedAt: new Date().toLocaleString('ar-EG')
  };
  db.saveDatabase();

  res.redirect('/guardian?msg=' + encodeURIComponent('تم تفعيل الإشراف العائلي بنجاح! احتفظ بكود المتابعة لولي الأمر.') + '&newCode=' + encodeURIComponent(accessCode));
});

app.post('/guardian/remove', requireAuth, (req, res) => {
  delete db.state.guardians[req.user.id];
  db.saveDatabase();
  res.redirect('/guardian?msg=' + encodeURIComponent('تم تعطيل وضع ولي الأمر.'));
});

app.post('/guardian/portal', authLimiter, (req, res) => {
  const memberCode = String(req.body.memberCode || '').trim().toUpperCase();
  const accessCode = String(req.body.accessCode || '').trim().toUpperCase();

  const member = db.getAllUsers().find(u => String(u.memberCode || '').toUpperCase() === memberCode);
  const gConfig = member ? db.state.guardians[member.id] : null;
  if (!member || !gConfig || !gConfig.isActive || !sec.verifyPassword(accessCode, gConfig.accessCodeHash)) {
    return res.render('guardian', {
      myGuardian: req.user ? (db.state.guardians[req.user.id] || null) : null,
      portalReport: null,
      newAccessCode: null,
      msg: null,
      error: 'كود العضو أو كود ولي الأمر غير صحيح.'
    });
  }

  const uid = Number(member.id);
  const conversations = [];
  Object.keys(db.state.directMessages).forEach(key => {
    const parts = key.split('_').map(Number);
    if (!parts.includes(uid)) return;
    const otherId = parts.find(p => p !== uid);
    const other = findUserById(otherId);
    const msgs = db.state.directMessages[key] || [];
    if (!other || msgs.length === 0) return;
    const flaggedCount = msgs.filter(m => m.isFlagged).length;
    conversations.push({
      partnerName: other.name,
      partnerCode: other.memberCode,
      partnerCity: other.city,
      partnerVerified: Boolean(other.verified),
      matchScore: calculateSmartMatch(other, member).score,
      messageCount: msgs.length,
      flaggedCount,
      lastMessageTime: msgs[msgs.length - 1].time || ''
    });
  });

  res.render('guardian', {
    myGuardian: req.user ? (db.state.guardians[req.user.id] || null) : null,
    portalReport: {
      member: db.sanitizeUserForView(member),
      guardianName: gConfig.guardianName,
      relationLabel: RELATION_LABELS[gConfig.relation] || gConfig.relation,
      requireGuardianInChat: gConfig.requireGuardianInChat,
      conversations
    },
    newAccessCode: null,
    msg: null,
    error: null
  });
});

// ==========================================
// 10. الرسائل المشفرة (AES-256-GCM) والرقابة الآلية
// ==========================================
app.get('/inbox', requireAuth, (req, res) => {
  const uid = Number(req.user.id);
  const convs = [];

  Object.keys(db.state.directMessages).forEach(key => {
    const parts = key.split('_').map(Number);
    if (!parts.includes(uid)) return;
    const otherId = parts.find(p => p !== uid);
    const other = findUserById(otherId);
    if (!other || other.isBanned || db.isBlockedBetween(req.user, other)) return;
    const msgs = db.state.directMessages[key] || [];
    if (msgs.length === 0) return;
    const lastMsg = msgs[msgs.length - 1];
    convs.push({
      partner: db.sanitizeUserForView(other),
      showAvatar: canViewAvatar(other, req.user),
      matchScore: calculateSmartMatch(other, req.user).score,
      lastText: decryptMsg(lastMsg).slice(0, 80),
      lastSenderIsMe: Number(lastMsg.senderId) === uid,
      lastTime: lastMsg.time || '',
      totalMessages: msgs.length,
      flaggedCount: msgs.filter(m => m.isFlagged).length
    });
  });

  res.render('inbox', { conversations: convs });
});

app.post('/inbox/delete/:id', requireAuth, (req, res) => {
  const targetId = Number(req.params.id);
  if (!Number.isInteger(targetId) || targetId <= 0) {
    return res.redirect('/inbox');
  }

  const key = db.getConversationKey(req.user.id, targetId);
  if (db.state.directMessages && Object.prototype.hasOwnProperty.call(db.state.directMessages, key)) {
    delete db.state.directMessages[key];
    db.saveDatabase();
  }

  const wantsJson =
    req.headers['x-requested-with'] === 'XMLHttpRequest' ||
    String(req.headers.accept || '').includes('application/json');

  if (wantsJson) {
    return res.json({ ok: true });
  }
  return res.redirect('/inbox');
});

app.get('/chat/:id', requireAuth, (req, res) => {
  const target = findUserById(req.params.id);
  if (!target || Number(target.id) === Number(req.user.id) || target.isBanned) {
    return res.redirect('/inbox');
  }
  if (db.isBlockedBetween(req.user, target)) {
    return res.redirect('/profile/' + target.id + '?msg=' + encodeURIComponent('لا يمكن بدء محادثة بسبب وجود حظر.'));
  }

  const key = db.getConversationKey(req.user.id, target.id);
  const existingMsgs = db.state.directMessages[key] || [];

  if (!req.user.isVip && existingMsgs.length === 0) {
    const today = new Date().toISOString().slice(0, 10);
    const reg = findRegUserById(req.user.id);
    if (reg) {
      if (!reg.dailyChats || reg.dailyChats.date !== today) {
        reg.dailyChats = { date: today, targets: [] };
      }
      if (!reg.dailyChats.targets.includes(target.id)) {
        if (reg.dailyChats.targets.length >= FREE_DAILY_NEW_CHATS) {
          return res.redirect('/vip?limit=1');
        }
        reg.dailyChats.targets.push(target.id);
        db.saveDatabase();
      }
    }
  }

  const messages = existingMsgs.map(m => ({
    id: m.id || 0,
    senderId: Number(m.senderId),
    senderName: m.senderName || '',
    text: decryptMsg(m),
    time: m.time || '',
    isFlagged: Boolean(m.isFlagged),
    flagReason: m.flagReason || ''
  }));

  res.render('chat', {
    partner: db.sanitizeUserForView(target),
    showAvatar: canViewAvatar(target, req.user),
    match: calculateSmartMatch(target, req.user),
    messages,
    partnerGuardianActive: Boolean(db.state.guardians[target.id]?.isActive && db.state.guardians[target.id]?.requireGuardianInChat),
    myGuardianActive: Boolean(db.state.guardians[req.user.id]?.isActive)
  });
});

app.get('/api/user-chat/:id', requireAuth, apiLimiter, (req, res) => {
  const target = findUserById(req.params.id);
  if (!target || db.isBlockedBetween(req.user, target)) return res.json({ messages: [] });
  const key = db.getConversationKey(req.user.id, target.id);
  const msgs = (db.state.directMessages[key] || []).map(m => ({
    id: m.id || 0,
    senderId: Number(m.senderId),
    text: decryptMsg(m),
    time: m.time || '',
    isFlagged: Boolean(m.isFlagged),
    flagReason: m.flagReason || ''
  }));
  res.json({ messages: msgs });
});

app.post('/api/user-chat/:id', requireAuth, apiLimiter, async (req, res) => {
  const target = findUserById(req.params.id);
  if (!target || Number(target.id) === Number(req.user.id) || target.isBanned) {
    return res.status(404).json({ error: 'العضو غير متاح.' });
  }
  if (db.isBlockedBetween(req.user, target)) {
    return res.status(403).json({ error: 'لا يمكن إرسال رسائل بسبب وجود حظر.' });
  }

  const text = String(req.body.text || '').trim().slice(0, 1500);
  if (!text) return res.status(400).json({ error: 'الرسالة فارغة.' });

  const mod = inspectMessage(text);
  const encrypted = sec.encryptText(text);
  const msgId = db.nextId('dmId');
  const key = db.getConversationKey(req.user.id, target.id);

  const msgObj = {
    id: msgId,
    senderId: req.user.id,
    senderName: req.user.name,
    encrypted,
    isFlagged: mod.flagged,
    flagReason: mod.summary,
    time: new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }),
    isoDate: new Date().toISOString()
  };

  if (!db.state.directMessages[key]) db.state.directMessages[key] = [];
  db.state.directMessages[key].push(msgObj);

  if (mod.flagged) {
    db.state.moderationFlags.unshift({
      id: db.nextId('flagId'),
      sourceType: 'direct_message',
      sourceKey: key,
      sourceId: msgId,
      senderId: req.user.id,
      senderName: req.user.name,
      matchedRule: mod.summary,
      severity: mod.highestSeverity,
      status: 'open',
      createdAt: new Date().toLocaleString('ar-EG')
    });
  }

  db.saveDatabase();
  db.syncDirectMessageToMySQL(req.user.id, target.id, msgObj);

  let replyMessage = null;
  if (target.isDemo && !mod.flagged) {
    const replyText = await generateDemoUserReply(target, req.user, db.state.directMessages[key], text);
    const replyId = db.nextId('dmId');
    const replyObj = {
      id: replyId,
      senderId: target.id,
      senderName: target.name,
      encrypted: sec.encryptText(replyText),
      isFlagged: false,
      flagReason: '',
      time: new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }),
      isoDate: new Date().toISOString()
    };
    db.state.directMessages[key].push(replyObj);
    db.saveDatabase();
    db.syncDirectMessageToMySQL(target.id, req.user.id, replyObj);

    replyMessage = {
      id: replyId,
      senderId: target.id,
      text: replyText,
      time: replyObj.time,
      isFlagged: false,
      flagReason: ''
    };
  }

  res.json({
    ok: true,
    message: {
      id: msgId,
      senderId: req.user.id,
      text,
      time: msgObj.time,
      isFlagged: mod.flagged,
      flagReason: mod.summary
    },
    replyMessage,
    warning: mod.flagged
      ? `تنبيه رقابة آلية: تم رصد (${mod.summary}). حفاظاً على أمانك وأمان الطرف الآخر تم إرسال إشعار لمراجعة الإدارة.`
      : null
  });
});

// ==========================================
// 11. مجموعات الدردشة المشفرة مع Polling والرقابة
// ==========================================
app.get('/groups', requireAuth, (req, res) => {
  const visibleGroups = db.state.chatGroups.filter(
    g => g.status === 'approved' || Number(g.createdById) === Number(req.user.id)
  );
  const activeId = Number(req.query.active) || (visibleGroups.find(g => g.status === 'approved')?.id || 0);
  const activeGroup = visibleGroups.find(g => Number(g.id) === activeId) || null;
  const activeMessages = activeGroup
    ? (activeGroup.messages || []).map(m => ({
        id: m.id || 0,
        senderId: Number(m.senderId),
        senderName: m.senderName || 'عضو',
        text: decryptMsg(m),
        time: m.time || '',
        isFlagged: Boolean(m.isFlagged),
        flagReason: m.flagReason || ''
      }))
    : [];

  res.render('groups', {
    groups: visibleGroups,
    activeGroup,
    activeMessages,
    msg: req.query.msg || null
  });
});

app.post('/groups/create', requireAuth, (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80);
  const description = String(req.body.description || '').trim().slice(0, 300);
  if (name.length < 3) {
    return res.redirect('/groups?msg=' + encodeURIComponent('اسم المجموعة يجب أن يكون 3 أحرف على الأقل.'));
  }

  const groupId = db.state.chatGroups.reduce((m, g) => Math.max(m, Number(g.id) || 0), 0) + 1;
  db.state.chatGroups.unshift({
    id: groupId,
    name,
    description: description || 'مجموعة نقاش أسري وتوعوي بإشراف الإدارة.',
    status: 'pending',
    createdById: req.user.id,
    createdByName: req.user.name,
    createdAt: new Date().toLocaleString('ar-EG'),
    messages: []
  });
  db.saveDatabase();
  res.redirect('/groups?msg=' + encodeURIComponent('تم إرسال طلب إنشاء المجموعة وبانتظار موافقة الإدارة.'));
});

app.get('/api/groups/:id/messages', requireAuth, apiLimiter, (req, res) => {
  const group = db.state.chatGroups.find(g => Number(g.id) === Number(req.params.id) && g.status === 'approved');
  if (!group) return res.json({ messages: [] });
  const messages = (group.messages || []).map(m => ({
    id: m.id || 0,
    senderId: Number(m.senderId),
    senderName: m.senderName || 'عضو',
    text: decryptMsg(m),
    time: m.time || '',
    isFlagged: Boolean(m.isFlagged),
    flagReason: m.flagReason || ''
  }));
  res.json({ messages });
});

app.post('/groups/:id/message', requireAuth, apiLimiter, (req, res) => {
  const group = db.state.chatGroups.find(g => Number(g.id) === Number(req.params.id) && g.status === 'approved');
  const wantsJson = req.headers['x-requested-with'] === 'XMLHttpRequest' || String(req.headers.accept || '').includes('application/json');
  if (!group) {
    return wantsJson ? res.status(404).json({ error: 'المجموعة غير معتمدة أو غير موجودة.' }) : res.redirect('/groups');
  }

  const text = String(req.body.text || '').trim().slice(0, 1000);
  if (!text) {
    return wantsJson ? res.status(400).json({ error: 'الرسالة فارغة.' }) : res.redirect('/groups?active=' + group.id);
  }

  const mod = inspectMessage(text);
  const msgId = db.nextId('groupMsgId');
  const msgObj = {
    id: msgId,
    senderId: req.user.id,
    senderName: req.user.name,
    encrypted: sec.encryptText(text),
    isFlagged: mod.flagged,
    flagReason: mod.summary,
    time: new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
  };
  if (!Array.isArray(group.messages)) group.messages = [];
  group.messages.push(msgObj);

  if (mod.flagged) {
    db.state.moderationFlags.unshift({
      id: db.nextId('flagId'),
      sourceType: 'group_message',
      sourceKey: String(group.id),
      sourceId: msgId,
      senderId: req.user.id,
      senderName: req.user.name,
      matchedRule: mod.summary,
      severity: mod.highestSeverity,
      status: 'open',
      createdAt: new Date().toLocaleString('ar-EG')
    });
  }
  db.saveDatabase();

  if (wantsJson) {
    return res.json({
      ok: true,
      message: {
        id: msgId,
        senderId: req.user.id,
        senderName: req.user.name,
        text,
        time: msgObj.time,
        isFlagged: mod.flagged,
        flagReason: mod.summary
      },
      warning: mod.flagged ? `تنبيه رقابة آلية: تم رصد (${mod.summary}).` : null
    });
  }
  res.redirect('/groups?active=' + group.id);
});

// ==========================================
// 12. المستشار الذكي (مساعد ذكاء اصطناعي شامل)
// ==========================================
app.get('/bot', (req, res) => res.redirect('/?openBot=1'));

app.get('/api/ai-chat/history', requireAuth, (req, res) => {
  const history = db.state.aiConversations[req.user.id] || [];
  res.json({ history });
});

app.post('/api/ai-chat/clear', requireAuth, (req, res) => {
  db.state.aiConversations[req.user.id] = [];
  db.saveDatabase();
  res.json({ ok: true });
});

app.post('/api/ai-chat', requireAuth, apiLimiter, async (req, res) => {
  const prompt = String(req.body.message || '').trim().slice(0, 1500);
  if (!prompt) return res.status(400).json({ error: 'اكتب سؤالك أولاً.' });

  if (!db.state.aiConversations[req.user.id]) db.state.aiConversations[req.user.id] = [];
  const history = db.state.aiConversations[req.user.id];

  const systemPrompt = `أنت مساعد ذكاء اصطناعي شامل، ذكي، عملي، ومباشر داخل منصة مودة تك.
تساعد المستخدم في أي شيء يسأل عنه: البرمجة، تطوير الويب، قواعد البيانات، الدراسة، التخطيط، كتابة النصوص، حل المشكلات التقنية، أو أي موضوع عام.
تحدث باللغة العربية الواضحة والمنظمة، وقدّم إجابات دقيقة ومفيدة دون حشو أو تقييد بموضوع واحد.`;

  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.slice(-12).map(h => ({ role: h.role, content: h.content })),
    { role: 'user', content: prompt }
  ];

  let reply = await callGroqChat(messages, 900);
  if (!reply) {
    reply = 'تعذر الاتصال بخدمة الذكاء الاصطناعي حالياً. تأكد من ضبط GROQ_API_KEY في إعدادات البيئة ثم أعد المحاولة.';
  }

  const nowTime = new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
  history.push({ role: 'user', content: prompt, time: nowTime });
  history.push({ role: 'assistant', content: reply, time: nowTime });
  if (history.length > 50) db.state.aiConversations[req.user.id] = history.slice(-50);
  db.saveDatabase();

  res.json({
    ok: true,
    reply,
    recommendations: []
  });
});

// ==========================================
// 13. مراكز الإرشاد الأسري وحجز الجلسات الأونلاين
// ==========================================
app.get('/counseling', (req, res) => {
  const govFilter = String(req.query.governorate || '').trim();
  const qFilter = String(req.query.q || '').trim().toLowerCase();

  let counselors = db.state.counselors.filter(c => c.isActive);
  if (govFilter) counselors = counselors.filter(c => c.governorate === govFilter);
  if (qFilter) {
    counselors = counselors.filter(
      c =>
        c.fullName.toLowerCase().includes(qFilter) ||
        String(c.centerName || '').toLowerCase().includes(qFilter) ||
        String(c.specialty || '').toLowerCase().includes(qFilter)
    );
  }

  const enriched = counselors.map(c => ({
    ...c,
    availableSlots: db.state.counselorSlots.filter(s => Number(s.counselorId) === Number(c.id) && !s.isBooked)
  }));

  const myBookings = req.user
    ? db.state.counselingBookings
        .filter(b => Number(b.userId) === Number(req.user.id))
        .map(b => ({
          ...b,
          counselor: db.state.counselors.find(c => Number(c.id) === Number(b.counselorId)) || null,
          slot: db.state.counselorSlots.find(s => Number(s.id) === Number(b.slotId)) || null
        }))
        .sort((a, b) => b.id - a.id)
    : [];

  res.render('counseling', {
    counselors: enriched,
    myBookings,
    filters: { governorate: govFilter, q: req.query.q || '' },
    booked: req.query.booked === '1',
    msg: req.query.msg || null,
    error: req.query.error || null
  });
});

app.post('/counseling/book', requireAuth, (req, res) => {
  const counselorId = Number(req.body.counselorId);
  const slotId = Number(req.body.slotId);
  const topic = String(req.body.topic || '').trim().slice(0, 200);

  const counselor = db.state.counselors.find(c => Number(c.id) === counselorId && c.isActive);
  const slot = db.state.counselorSlots.find(s => Number(s.id) === Number(slotId) && Number(s.counselorId) === counselorId);

  if (!counselor || !slot) {
    return res.redirect('/counseling?error=' + encodeURIComponent('الموعد أو المستشار غير متاح.'));
  }
  if (slot.isBooked) {
    return res.redirect('/counseling?error=' + encodeURIComponent('تم حجز هذا الموعد بالفعل، يرجى اختيار موعد آخر.'));
  }

  slot.isBooked = true;
  const bookingId = db.nextId('counselingBookingId');
  const roomCode = `Mawadda-Session-${bookingId}-${crypto.randomBytes(3).toString('hex')}`;
  const meetingLink = `https://meet.jit.si/${roomCode}`;

  db.state.counselingBookings.unshift({
    id: bookingId,
    userId: req.user.id,
    userName: req.user.name,
    counselorId,
    slotId,
    topic: topic || 'استشارة تأهيل وتوافق قبل الزواج',
    meetingLink,
    status: 'pending',
    createdAt: new Date().toLocaleString('ar-EG'),
    isoDate: new Date().toISOString()
  });
  db.saveDatabase();
  res.redirect('/counseling?booked=1&msg=' + encodeURIComponent('تم حجز الجلسة الاستشارية وتوليد رابط الاجتماع الأونلاين بنجاح!'));
});

app.post('/counseling/bookings/:id/cancel', requireAuth, (req, res) => {
  const booking = db.state.counselingBookings.find(
    b => Number(b.id) === Number(req.params.id) && Number(b.userId) === Number(req.user.id)
  );
  if (!booking || booking.status === 'completed') {
    return res.redirect('/counseling');
  }
  booking.status = 'cancelled';
  const slot = db.state.counselorSlots.find(s => Number(s.id) === Number(booking.slotId));
  if (slot) slot.isBooked = false;
  db.saveDatabase();
  res.redirect('/counseling?msg=' + encodeURIComponent('تم إلغاء الحجز وإتاحة الموعد من جديد.'));
});

// ==========================================
// 14. سوق خدمات الزواج والمأذونين الشرعيين المعتمدين
// ==========================================
app.get('/marketplace', (req, res) => {
  const category = String(req.query.category || 'all').trim();
  const governorate = String(req.query.governorate || '').trim();
  const q = String(req.query.q || '').trim().toLowerCase();
  const maxPrice = Number(req.query.maxPrice) || 0;

  let providers = db.state.serviceProviders.filter(p => p.isActive);
  if (category && category !== 'all') providers = providers.filter(p => p.category === category);
  if (governorate) providers = providers.filter(p => p.governorate === governorate);
  if (maxPrice > 0) providers = providers.filter(p => Number(p.priceMin) <= maxPrice);
  if (q) {
    providers = providers.filter(
      p =>
        p.name.toLowerCase().includes(q) ||
        String(p.description || '').toLowerCase().includes(q) ||
        String(p.city || '').toLowerCase().includes(q)
    );
  }

  const enriched = providers.map(p => ({
    ...p,
    categoryLabel: CATEGORY_LABELS[p.category] || p.category,
    discountedMin: Math.round(Number(p.priceMin) * (1 - (Number(p.discountPct) || 0) / 100)),
    reviews: db.state.serviceReviews.filter(r => Number(r.providerId) === Number(p.id)).slice(0, 4)
  }));

  const myBookings = req.user
    ? db.state.serviceBookings
        .filter(b => Number(b.userId) === Number(req.user.id))
        .map(b => ({
          ...b,
          provider: db.state.serviceProviders.find(p => Number(p.id) === Number(b.providerId)) || null
        }))
        .sort((a, b) => b.id - a.id)
    : [];

  res.render('marketplace', {
    providers: enriched,
    myBookings,
    filters: { category, governorate, q: req.query.q || '', maxPrice: maxPrice || '' },
    booked: req.query.booked === '1',
    msg: req.query.msg || null,
    error: req.query.error || null
  });
});

app.post('/marketplace/book', requireAuth, (req, res) => {
  const providerId = Number(req.body.providerId);
  const provider = db.state.serviceProviders.find(p => Number(p.id) === providerId && p.isActive);
  if (!provider) {
    return res.redirect('/marketplace?error=' + encodeURIComponent('الجهة الخدمية غير موجودة.'));
  }

  const preferredDate = String(req.body.preferredDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(preferredDate)) {
    return res.redirect('/marketplace?error=' + encodeURIComponent('يرجى تحديد تاريخ مناسب للحجز المبدئي.'));
  }

  const booking = {
    id: db.nextId('serviceBookingId'),
    providerId,
    userId: req.user.id,
    userName: req.user.name,
    userPhone: req.user.phone,
    preferredDate,
    budgetEstimate: Number(req.body.budgetEstimate) || provider.priceMin,
    notes: String(req.body.notes || '').trim().slice(0, 400),
    status: 'pending',
    createdAt: new Date().toLocaleString('ar-EG'),
    isoDate: new Date().toISOString()
  };
  db.state.serviceBookings.unshift(booking);
  db.saveDatabase();
  res.redirect('/marketplace?booked=1&msg=' + encodeURIComponent(`تم إرسال طلب الحجز المبدئي إلى "${provider.name}" بنجاح.`));
});

app.post('/marketplace/:providerId/review', requireAuth, (req, res) => {
  const providerId = Number(req.params.providerId);
  const provider = db.state.serviceProviders.find(p => Number(p.id) === providerId && p.isActive);
  if (!provider) return res.redirect('/marketplace');

  const rating = Math.max(1, Math.min(5, Math.round(Number(req.body.rating) || 5)));
  const comment = String(req.body.comment || '').trim().slice(0, 300);

  const existing = db.state.serviceReviews.find(
    r => Number(r.providerId) === providerId && Number(r.userId) === Number(req.user.id)
  );
  if (existing) {
    existing.rating = rating;
    existing.comment = comment;
    existing.createdAt = new Date().toLocaleString('ar-EG');
  } else {
    db.state.serviceReviews.unshift({
      id: db.nextId('serviceReviewId'),
      providerId,
      userId: req.user.id,
      userName: req.user.name,
      rating,
      comment,
      createdAt: new Date().toLocaleString('ar-EG')
    });
  }
  db.recomputeProviderRating(providerId);
  db.saveDatabase();
  res.redirect('/marketplace?msg=' + encodeURIComponent('تم حفظ تقييمك بنجاح، شكراً لك!'));
});

// ==========================================
// 15. باقة VIP وإيصالات التحويل (Fail-Closed)
// ==========================================
app.get('/vip', requireAuth, (req, res) => {
  const myRequests = db.state.vipRequests
    .filter(r => Number(r.userId) === Number(req.user.id))
    .sort((a, b) => b.id - a.id);

  res.render('vip', {
    myRequests,
    limitReached: req.query.limit === '1',
    submitted: req.query.submitted === '1',
    error: req.query.error || null,
    monthlyPrice: VIP_DEFAULT_AMOUNT,
    quarterlyPrice: VIP_QUARTERLY_AMOUNT
  });
});

app.post('/vip/request', requireAuth, uploadLimiter, async (req, res) => {
  const plan = req.body.plan === 'quarterly' ? 'quarterly' : 'monthly';
  const expectedAmount = plan === 'quarterly' ? VIP_QUARTERLY_AMOUNT : VIP_DEFAULT_AMOUNT;
  const senderPhone = String(req.body.senderPhone || '').trim();
  const receiptBase64 = String(req.body.receiptBase64 || '');

  if (!sec.isValidEgyptianMobile(senderPhone)) {
    return res.redirect('/vip?error=' + encodeURIComponent('يرجى إدخال رقم المحفظة المحوّل منه بشكل صحيح.'));
  }

  const receiptFile = sec.saveImageFile(receiptBase64, db.PRIVATE_RECEIPTS_DIR, `vip_u${req.user.id}`, 4_000_000);
  if (!receiptFile) {
    return res.redirect('/vip?error=' + encodeURIComponent('يرجى رفع صورة إيصال تحويل صحيحة (JPG/PNG/WEBP).'));
  }

  const aiCheck = await verifyTransferReceiptWithAI(receiptBase64, expectedAmount);

  const reqItem = {
    id: db.nextId('vipId'),
    userId: req.user.id,
    userName: req.user.name,
    memberCode: req.user.memberCode,
    planLabel: plan === 'quarterly' ? 'VIP 3 أشهر' : 'VIP شهري',
    amount: expectedAmount,
    senderPhone,
    receiptFile,
    aiCheckStatus: aiCheck.aiCheckStatus,
    aiNote: aiCheck.aiNote,
    status: 'pending',
    createdAt: new Date().toLocaleString('ar-EG'),
    isoDate: new Date().toISOString()
  };

  db.state.vipRequests.unshift(reqItem);
  db.saveDatabase();
  db.syncVipToMySQL(reqItem);
  res.redirect('/vip?submitted=1');
});

// ==========================================
// 16. لوحة تحكم الإدارة + التقارير التحليلية + CSV
// ==========================================
function buildAnalyticsData() {
  const allUsers = db.getAllUsers();
  const govMap = {};
  const genderMap = { ذكور: 0, إناث: 0 };
  const ageBrackets = { '18-24': 0, '25-29': 0, '30-35': 0, '36+': 0 };
  const financeMap = {};
  const housingMap = {};
  const mahrMap = {};

  allUsers.forEach(u => {
    const gov = extractGovFromCity(u.city);
    govMap[gov] = (govMap[gov] || 0) + 1;

    if (u.gender === 'أنثى') genderMap['إناث'] += 1;
    else genderMap['ذكور'] += 1;

    const age = Number(u.age) || 25;
    if (age <= 24) ageBrackets['18-24'] += 1;
    else if (age <= 29) ageBrackets['25-29'] += 1;
    else if (age <= 35) ageBrackets['30-35'] += 1;
    else ageBrackets['36+'] += 1;

    const q = u.quiz || {};
    if (q.finance) financeMap[q.finance] = (financeMap[q.finance] || 0) + 1;
    if (q.housing) housingMap[q.housing] = (housingMap[q.housing] || 0) + 1;
    if (q.mahrView) mahrMap[q.mahrView] = (mahrMap[q.mahrView] || 0) + 1;
  });

  const topGovernorates = Object.entries(govMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, count]) => ({ name, count }));

  const males = allUsers.filter(u => u.gender !== 'أنثى').slice(0, 15);
  const females = allUsers.filter(u => u.gender === 'أنثى').slice(0, 15);
  let sampleSum = 0;
  let sampleCount = 0;
  for (let i = 0; i < Math.min(males.length, females.length); i++) {
    sampleSum += calculateSmartMatch(females[i], males[i]).score;
    sampleCount += 1;
  }
  const avgMatchScore = sampleCount ? Math.round(sampleSum / sampleCount) : 0;

  let totalDirectMessages = 0;
  const activeConvs = Object.keys(db.state.directMessages).filter(k => {
    const len = (db.state.directMessages[k] || []).length;
    totalDirectMessages += len;
    return len > 0;
  }).length;

  return {
    totalUsers: allUsers.length,
    realUsers: allUsers.filter(u => !u.isDemo).length,
    verifiedCount: allUsers.filter(u => u.verified).length,
    vipCount: allUsers.filter(u => u.isVip).length,
    bannedCount: allUsers.filter(u => u.isBanned).length,
    pendingKycCount: db.state.kycRequests.filter(k => k.status === 'pending').length,
    pendingVipCount: db.state.vipRequests.filter(v => v.status === 'pending').length,
    pendingGroupsCount: db.state.chatGroups.filter(g => g.status === 'pending').length,
    openReportsCount: db.state.userReports.filter(r => r.status === 'open').length,
    openFlagsCount: db.state.moderationFlags.filter(f => f.status === 'open').length,
    pendingCounselingCount: db.state.counselingBookings.filter(b => b.status === 'pending').length,
    pendingServiceCount: db.state.serviceBookings.filter(b => b.status === 'pending').length,
    totalConversations: activeConvs,
    totalDirectMessages,
    avgMatchScore,
    topGovernorates,
    genderMap,
    ageBrackets,
    financeMap,
    housingMap,
    mahrMap
  };
}

app.get('/admin', (req, res) => {
  if (!req.isAdmin) {
    return res.render('admin', {
      authenticated: false,
      adminConfigured: Boolean((process.env.ADMIN_PASSWORD || '').trim()),
      error: req.query.err || null,
      msg: req.query.msg || null
    });
  }

  const analytics = buildAnalyticsData();
  const moderationFlagsView = db.state.moderationFlags.map(f => {
    let preview = '';
    if (f.sourceType === 'direct_message') {
      const msg = (db.state.directMessages[f.sourceKey] || []).find(m => Number(m.id) === Number(f.sourceId));
      preview = msg ? decryptMsg(msg) : '[الرسالة غير موجودة]';
    } else {
      const grp = db.state.chatGroups.find(g => String(g.id) === String(f.sourceKey));
      const msg = grp ? (grp.messages || []).find(m => Number(m.id) === Number(f.sourceId)) : null;
      preview = msg ? decryptMsg(msg) : '[الرسالة غير موجودة]';
    }
    return { ...f, previewText: preview };
  });

  const counselingBookingsView = db.state.counselingBookings.map(b => ({
    ...b,
    counselor: db.state.counselors.find(c => Number(c.id) === Number(b.counselorId)) || null,
    slot: db.state.counselorSlots.find(s => Number(s.id) === Number(b.slotId)) || null
  }));

  const serviceBookingsView = db.state.serviceBookings.map(b => ({
    ...b,
    provider: db.state.serviceProviders.find(p => Number(p.id) === Number(b.providerId)) || null
  }));

  const userSearch = String(req.query.userQ || '').trim().toLowerCase();
  let usersList = db.getAllUsers().map(u => db.sanitizeUserForView(u));
  if (userSearch) {
    usersList = usersList.filter(
      u =>
        u.name.toLowerCase().includes(userSearch) ||
        String(u.memberCode || '').toLowerCase().includes(userSearch) ||
        String(u.email || '').toLowerCase().includes(userSearch) ||
        String(u.phone || '').includes(userSearch)
    );
  }

  res.render('admin', {
    authenticated: true,
    adminConfigured: true,
    activeTab: String(req.query.tab || 'overview'),
    msg: req.query.msg || null,
    error: req.query.err || null,
    userSearch: req.query.userQ || '',
    analytics,
    kycRequests: db.state.kycRequests,
    vipRequests: db.state.vipRequests,
    moderationFlags: moderationFlagsView,
    reports: db.state.userReports,
    chatGroups: db.state.chatGroups,
    counselingBookings: counselingBookingsView,
    serviceBookings: serviceBookingsView,
    providers: db.state.serviceProviders,
    auditLogs: db.state.auditLogs.slice(0, 60),
    loginLogs: (db.state.loginLogs || []).slice(0, 150),
    usersList: usersList.slice(0, 120)
  });
});

app.post('/admin/login', adminLoginLimiter, (req, res) => {
  const configuredPass = (process.env.ADMIN_PASSWORD || '').trim();
  if (!configuredPass) {
    return res.redirect('/admin?err=' + encodeURIComponent('لم يتم ضبط ADMIN_PASSWORD داخل ملف .env بعد.'));
  }
  const entered = String(req.body.password || '').trim();
  if (!sec.safeEqual(entered, configuredPass)) {
    return res.redirect('/admin?err=' + encodeURIComponent('كلمة مرور الإدارة غير صحيحة.'));
  }
  const token = sec.signToken({ role: 'admin' }, ADMIN_TOKEN_SECRET, 4 * 3600);
  setSignedCookie(req, res, ADMIN_COOKIE, token, 4 * 3600);
  db.logAdminAction('admin_login', 'session', 'admin', 'دخول ناجح للوحة الإدارة', req.ip);
  res.redirect('/admin?msg=' + encodeURIComponent('تم تسجيل الدخول إلى لوحة الإدارة بنجاح.'));
});

app.post('/admin/logout', (req, res) => {
  clearAuthCookie(req, res, ADMIN_COOKIE);
  res.redirect('/admin');
});

app.post('/admin/kyc/:id/action', requireAdmin, (req, res) => {
  const kyc = db.state.kycRequests.find(k => Number(k.id) === Number(req.params.id));
  if (!kyc) return res.redirect('/admin?tab=kyc');
  const action = req.body.action === 'approve' ? 'approve' : 'reject';
  kyc.status = action === 'approve' ? 'approved' : 'rejected';
  kyc.adminNotes = String(req.body.adminNotes || '').trim().slice(0, 300);
  kyc.reviewedAt = new Date().toLocaleString('ar-EG');

  applyUserUpdate(kyc.userId, {
    verified: action === 'approve',
    kycStatus: kyc.status
  });
  db.logAdminAction(`kyc_${action}`, 'kyc', kyc.id, `العضو ${kyc.memberCode}: ${kyc.adminNotes || kyc.status}`, req.ip);
  db.syncKycToMySQL(kyc);
  res.redirect('/admin?tab=kyc&msg=' + encodeURIComponent('تم تحديث حالة توثيق الهوية بنجاح.'));
});

app.post('/admin/vip/:id/action', requireAdmin, (req, res) => {
  const reqItem = db.state.vipRequests.find(v => Number(v.id) === Number(req.params.id));
  if (!reqItem) return res.redirect('/admin?tab=vip');
  const action = req.body.action === 'approve' ? 'approve' : 'reject';
  reqItem.status = action === 'approve' ? 'approved' : 'rejected';
  reqItem.reviewedAt = new Date().toLocaleString('ar-EG');

  if (action === 'approve') {
    applyUserUpdate(reqItem.userId, { isVip: true });
  }
  db.logAdminAction(`vip_${action}`, 'vip', reqItem.id, `طلب ${reqItem.memberCode} بمبلغ ${reqItem.amount} ج.م`, req.ip);
  db.saveDatabase();
  res.redirect('/admin?tab=vip&msg=' + encodeURIComponent('تم تحديث حالة طلب VIP.'));
});

app.post('/admin/flag/:id/action', requireAdmin, (req, res) => {
  const flag = db.state.moderationFlags.find(f => Number(f.id) === Number(req.params.id));
  if (!flag) return res.redirect('/admin?tab=moderation');
  const action = String(req.body.action || 'dismiss');

  if (action === 'delete_msg') {
    const redacted = sec.encryptText('[تم حذف محتوى هذه الرسالة بواسطة الإشراف لمخالفتها سياسات المنصة]');
    if (flag.sourceType === 'direct_message') {
      const msg = (db.state.directMessages[flag.sourceKey] || []).find(m => Number(m.id) === Number(flag.sourceId));
      if (msg) msg.encrypted = redacted;
    } else {
      const grp = db.state.chatGroups.find(g => String(g.id) === String(flag.sourceKey));
      const msg = grp ? (grp.messages || []).find(m => Number(m.id) === Number(flag.sourceId)) : null;
      if (msg) msg.encrypted = redacted;
    }
    flag.status = 'deleted';
  } else if (action === 'ban_sender') {
    applyUserUpdate(flag.senderId, { isBanned: true });
    flag.status = 'warned';
  } else if (action === 'warn') {
    flag.status = 'warned';
  } else {
    flag.status = 'dismissed';
  }

  db.logAdminAction(`flag_${action}`, 'moderation_flag', flag.id, `المرسل: ${flag.senderName}`, req.ip);
  res.redirect('/admin?tab=moderation&msg=' + encodeURIComponent('تم التعامل مع التنبيه الرقابي.'));
});

app.post('/admin/report/:id/action', requireAdmin, (req, res) => {
  const rep = db.state.userReports.find(r => Number(r.id) === Number(req.params.id));
  if (!rep) return res.redirect('/admin?tab=reports');
  const action = String(req.body.action || 'resolve');
  if (action === 'ban_target') {
    applyUserUpdate(rep.targetId, { isBanned: true });
    rep.status = 'resolved';
  } else if (action === 'dismiss') {
    rep.status = 'dismissed';
  } else {
    rep.status = 'resolved';
  }
  db.logAdminAction(`report_${action}`, 'report', rep.id, `ضد العضو ${rep.targetName}`, req.ip);
  res.redirect('/admin?tab=reports&msg=' + encodeURIComponent('تم تحديث حالة البلاغ.'));
});

app.post('/admin/user/:id/action', requireAdmin, async (req, res) => {
  const target = findUserById(req.params.id);
  if (!target) return res.redirect('/admin?tab=users');
  const action = String(req.body.action || '');
  if (action === 'delete') {
    await db.deleteUserCompletely(target.id);
    db.logAdminAction('user_delete', 'user', target.id, `حذف نهائي: ${target.name} (${target.memberCode})`, req.ip);
    return res.redirect('/admin?tab=users&msg=' + encodeURIComponent('تم حذف الحساب بالكامل من النظام.'));
  }
  if (action === 'ban') applyUserUpdate(target.id, { isBanned: true });
  else if (action === 'unban') applyUserUpdate(target.id, { isBanned: false });
  else if (action === 'verify') applyUserUpdate(target.id, { verified: true, kycStatus: 'approved' });
  else if (action === 'unverify') applyUserUpdate(target.id, { verified: false, kycStatus: 'unverified' });
  else if (action === 'toggle_vip') applyUserUpdate(target.id, { isVip: !target.isVip });

  db.logAdminAction(`user_${action}`, 'user', target.id, target.memberCode, req.ip);
  res.redirect('/admin?tab=users&msg=' + encodeURIComponent('تم تحديث حالة العضو.'));
});

app.post('/admin/group/:id/action', requireAdmin, (req, res) => {
  const idx = db.state.chatGroups.findIndex(g => Number(g.id) === Number(req.params.id));
  if (idx === -1) return res.redirect('/admin?tab=groups');
  const action = String(req.body.action || 'approve');
  const grp = db.state.chatGroups[idx];
  if (action === 'delete') {
    db.state.chatGroups.splice(idx, 1);
  } else {
    grp.status = action === 'approve' ? 'approved' : 'rejected';
  }
  db.logAdminAction(`group_${action}`, 'chat_group', req.params.id, grp.name, req.ip);
  res.redirect('/admin?tab=groups&msg=' + encodeURIComponent('تم تحديث حالة المجموعة.'));
});

app.post('/admin/counseling/:id/action', requireAdmin, (req, res) => {
  const booking = db.state.counselingBookings.find(b => Number(b.id) === Number(req.params.id));
  if (!booking) return res.redirect('/admin?tab=bookings');
  const action = ['confirmed', 'completed', 'cancelled'].includes(req.body.action) ? req.body.action : 'confirmed';
  booking.status = action;
  if (action === 'cancelled') {
    const slot = db.state.counselorSlots.find(s => Number(s.id) === Number(booking.slotId));
    if (slot) slot.isBooked = false;
  }
  db.logAdminAction(`counseling_${action}`, 'counseling_booking', booking.id, booking.userName, req.ip);
  res.redirect('/admin?tab=bookings&msg=' + encodeURIComponent('تم تحديث حالة الجلسة الاستشارية.'));
});

app.post('/admin/service-booking/:id/action', requireAdmin, (req, res) => {
  const booking = db.state.serviceBookings.find(b => Number(b.id) === Number(req.params.id));
  if (!booking) return res.redirect('/admin?tab=bookings');
  const action = ['contacted', 'confirmed', 'rejected'].includes(req.body.action) ? req.body.action : 'contacted';
  booking.status = action;
  db.logAdminAction(`service_booking_${action}`, 'service_booking', booking.id, booking.userName, req.ip);
  res.redirect('/admin?tab=bookings&msg=' + encodeURIComponent('تم تحديث حالة حجز الخدمة.'));
});

app.post('/admin/providers/add', requireAdmin, (req, res) => {
  const category = Object.keys(CATEGORY_LABELS).includes(req.body.category) ? req.body.category : 'other';
  const name = String(req.body.name || '').trim().slice(0, 150);
  const governorate = String(req.body.governorate || 'القاهرة').trim();
  const city = String(req.body.city || governorate).trim();
  const phone = String(req.body.phone || '').trim();
  if (!name || !phone) {
    return res.redirect('/admin?tab=providers&err=' + encodeURIComponent('يرجى إدخال اسم الجهة ورقم التواصل.'));
  }

  const newProv = {
    id: db.nextId('providerId'),
    category,
    name,
    governorate,
    city,
    priceMin: Number(req.body.priceMin) || 0,
    priceMax: Number(req.body.priceMax) || 0,
    discountPct: Math.min(80, Math.max(0, Number(req.body.discountPct) || 0)),
    licenseNumber: String(req.body.licenseNumber || '').trim().slice(0, 80),
    phone,
    description: String(req.body.description || '').trim().slice(0, 500),
    ratingAvg: 5.0,
    isVerified: req.body.isVerified === '1',
    isActive: true
  };
  db.state.serviceProviders.unshift(newProv);
  db.syncProviderToMySQL(newProv);
  db.logAdminAction('provider_add', 'service_provider', newProv.id, newProv.name, req.ip);
  res.redirect('/admin?tab=providers&msg=' + encodeURIComponent('تمت إضافة مزود الخدمة إلى السوق بنجاح.'));
});

app.post('/admin/providers/:id/toggle', requireAdmin, (req, res) => {
  const p = db.state.serviceProviders.find(item => Number(item.id) === Number(req.params.id));
  if (!p) return res.redirect('/admin?tab=providers');
  if (req.body.field === 'verified') p.isVerified = !p.isVerified;
  else p.isActive = !p.isActive;
  db.syncProviderToMySQL(p);
  db.logAdminAction('provider_toggle', 'service_provider', p.id, p.name, req.ip);
  res.redirect('/admin?tab=providers&msg=' + encodeURIComponent('تم تحديث حالة مزود الخدمة.'));
});

function csvEscape(val) {
  const s = String(val == null ? '' : val).replace(/"/g, '""');
  return `"${s}"`;
}

app.get('/admin/export/analytics.csv', requireAdmin, (req, res) => {
  const a = buildAnalyticsData();
  const rows = [
    ['المؤشر', 'القيمة'],
    ['إجمالي الأعضاء', a.totalUsers],
    ['الأعضاء الحقيقيون', a.realUsers],
    ['الأعضاء الموثقون', a.verifiedCount],
    ['أعضاء VIP', a.vipCount],
    ['الحسابات المحظورة', a.bannedCount],
    ['متوسط نسبة التوافق (عينة)', `${a.avgMatchScore}%`],
    ['إجمالي المحادثات النشطة', a.totalConversations],
    ['إجمالي الرسائل المشفرة', a.totalDirectMessages],
    ['طلبات التوثيق المعلقة', a.pendingKycCount],
    ['التنبيهات الرقابية المفتوحة', a.openFlagsCount],
    ['', ''],
    ['أعلى المحافظات', 'عدد الأعضاء'],
    ...a.topGovernorates.map(g => [g.name, g.count]),
    ['', ''],
    ['الفئة العمرية', 'عدد الأعضاء'],
    ...Object.entries(a.ageBrackets),
    ['', ''],
    ['توزيع الموقف من تكاليف الزواج والمهر', 'عدد الأعضاء'],
    ...Object.entries(a.mahrMap),
    ['', ''],
    ['توزيع التوقعات المالية للإنفاق', 'عدد الأعضاء'],
    ...Object.entries(a.financeMap)
  ];
  const csv = '\uFEFF' + rows.map(r => r.map(csvEscape).join(',')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="mawadda-analytics-report.csv"');
  res.send(csv);
});

app.get('/admin/export/users.csv', requireAdmin, (req, res) => {
  const users = db.getAllUsers();
  const header = ['الكود', 'النوع', 'العمر', 'المحافظة', 'التعليم', 'الحالة_الاجتماعية', 'الدخل', 'موثق', 'VIP', 'الالتزام_الديني', 'الموقف_من_المهر', 'السكن'];
  const rows = [
    header,
    ...users.map(u => [
      u.memberCode,
      u.gender,
      u.age,
      extractGovFromCity(u.city),
      u.education || '',
      u.maritalStatus || '',
      u.incomeTier || '',
      u.verified ? 'نعم' : 'لا',
      u.isVip ? 'نعم' : 'لا',
      u.quiz?.religiousCommitment || '',
      u.quiz?.mahrView || '',
      u.quiz?.housing || ''
    ])
  ];
  const csv = '\uFEFF' + rows.map(r => r.map(csvEscape).join(',')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="mawadda-research-dataset.csv"');
  res.send(csv);
});

// ==========================================
// 17. معالجة المسارات غير الموجودة والأخطاء
// ==========================================
app.use((req, res) => {
  res.status(404).send(`
    <!DOCTYPE html>
    <html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>الصفحة غير موجودة — مودة</title>
    <style>body{font-family:system-ui,sans-serif;background:#f4f7f5;color:#1e3a32;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center}a{display:inline-block;margin-top:14px;padding:10px 20px;background:#2d5a4c;color:#fff;text-decoration:none;border-radius:10px}</style></head>
    <body><div><h1>404 — الصفحة غير موجودة</h1><p>الرابط الذي طلبته غير متوفر أو تم نقله.</p><a href="/">العودة إلى الرئيسية</a></div></body></html>
  `);
});

app.use((err, req, res, next) => {
  console.error('Server error:', err);
  if (req.path.startsWith('/api/')) {
    return res.status(500).json({ error: 'حدث خطأ داخلي في الخادم.' });
  }
  res.status(500).send('حدث خطأ غير متوقع في الخادم. يرجى المحاولة مرة أخرى.');
});

db.initMySQLIfConfigured().finally(() => {
  app.listen(PORT, () => {
    console.log(`🚀 Mawadda-Tech server running on http://localhost:${PORT}`);
    console.log(`🗄️  Database mode: ${db.getDbStatus().mode}`);
  });
});