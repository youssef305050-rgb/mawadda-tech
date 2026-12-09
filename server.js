require('dotenv').config({ override: true });

process.on('uncaughtException', (err) => {
  console.error('UNCAUGHT EXCEPTION:', err);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  console.error('UNHANDLED REJECTION:', reason);
  process.exit(1);
});

const express = require('express');
const bodyParser = require('body-parser');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const initialUsers = require('./usersData');

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_SECRET = process.env.ADMIN_PASSWORD || '##ASUSF16';
const SESSION_SECRET = process.env.SESSION_SECRET || `${ADMIN_SECRET}-mawadda-session-key`;
const VODAFONE_ETISALAT_WALLET = '01151142575';

const GOVERNORATE_CITIES = {
  'القاهرة': ['مدينة نصر', 'مصر الجديدة', 'المعادي', 'حلوان', 'شبرا', 'التجمع الخامس', 'الرحاب', 'الشروق', 'بدر', 'عين شمس', 'المطرية', 'السيدة زينب', 'باب الشعرية', 'الوايلي', 'المرج'],
  'الجيزة': ['الدقي', 'المهندسين', 'العجوزة', 'الهرم', 'فيصل', 'الشيخ زايد', '6 أكتوبر', 'البدرشين', 'العياط', 'الصف', 'أطفيح', 'أوسيم', 'كرداسة', 'منشأة القناطر', 'الحوامدية'],
  'الشرقية': ['الزقازيق', 'العاشر من رمضان', 'بلبيس', 'منيا القمح', 'أبو حماد', 'ههيا', 'الإبراهيمية', 'ديرب نجم', 'فاقوس', 'الحسينية', 'أبو كبير', 'كفر صقر', 'أولاد صقر', 'مشتول السوق', 'القنايات', 'صان الحجر'],
  'الدقهلية': ['المنصورة', 'طلخا', 'ميت غمر', 'السنبلاوين', 'بلقاس', 'دكرنس', 'شربين', 'منية النصر', 'المطرية', 'الجمالية', 'بني عبيد', 'أجا', 'تمي الأمديد', 'نبروه', 'الكردي', 'ميت سلسيل'],
  'الإسكندرية': ['المنتزه أول', 'المنتزه ثان', 'شرق الإسكندرية', 'وسط الإسكندرية', 'غرب الإسكندرية', 'الجمرك', 'العامرية أول', 'العامرية ثان', 'برج العرب'],
  'الغربية': ['طنطا', 'المحلة الكبرى', 'كفر الزيات', 'زفتى', 'السنطة', 'قطور', 'بسيون', 'سمنود'],
  'المنوفية': ['شبين الكوم', 'مدينة السادات', 'منوف', 'أشمون', 'الباجور', 'تلا', 'قويسنا', 'بركة السبع', 'الشهداء'],
  'القليوبية': ['بنها', 'شبرا الخيمة', 'قليوب', 'الخانكة', 'كفر شكر', 'طوخ', 'قها', 'العبور', 'الخصوص'],
  'البحيرة': ['دمنهور', 'كفر الدوار', 'رشيد', 'إدكو', 'أبو المطامير', 'الدلنجات', 'المحمودية', 'إيتاي البارود', 'حوش عيسى', 'شبراخيت', 'كوم حمادة', 'بدر', 'وادي النطرون', 'النوبارية الجديدة'],
  'كفر الشيخ': ['كفر الشيخ', 'دسوق', 'فوه', 'مطوبس', 'قلين', 'سيدي سالم', 'الرياض', 'بيلا', 'الحامول', 'برج البرلس'],
  'دمياط': ['دمياط', 'دمياط الجديدة', 'فارسكور', 'الزرقا', 'كفر سعد', 'رأس البر'],
  'بورسعيد': ['حي الشرق', 'حي العرب', 'حي المناخ', 'حي الضواحي', 'حي الزهور', 'حي الجنوب', 'بورفؤاد'],
  'الإسماعيلية': ['الإسماعيلية', 'فايد', 'القنطرة شرق', 'القنطرة غرب', 'التل الكبير', 'أبو صوير', 'نفيشة'],
  'السويس': ['حي السويس', 'حي الأربعين', 'حي الجناين', 'حي عتاقة', 'حي فيصل'],
  'الفيوم': ['الفيوم', 'الفيوم الجديدة', 'سنورس', 'إطسا', 'أبشواي', 'يوسف الصديق', 'طامية'],
  'بني سويف': ['بني سويف', 'بني سويف الجديدة', 'الواسطى', 'ناصر', 'إهناسيا', 'ببا', 'سمسطا', 'الفشن'],
  'المنيا': ['المنيا', 'المنيا الجديدة', 'ملوي', 'دير مواس', 'أبو قرقاص', 'سمالوط', 'مطاي', 'بني مزار', 'مغاغة', 'العدوة'],
  'أسيوط': ['أسيوط', 'أسيوط الجديدة', 'ديروط', 'القوصية', 'أبنوب', 'منفلوط', 'الفتح', 'أبو تيج', 'الغنايم', 'ساحل سليم', 'البداري', 'صدفا'],
  'سوهاج': ['سوهاج', 'سوهاج الجديدة', 'أخميم', 'البلينا', 'المراغة', 'المنشأة', 'دار السلام', 'جرجا', 'جهينة', 'ساقلتة', 'طما'],
  'قنا': ['قنا', 'قنا الجديدة', 'نجع حمادي', 'دشنا', 'قوص', 'نقادة', 'أبو تشت', 'الوقف', 'فرشوط'],
  'الأقصر': ['الأقصر', 'الأقصر الجديدة', 'طيبة الجديدة', 'إسنا', 'أرمنت', 'القرنة', 'الزينية', 'الطود'],
  'أسوان': ['أسوان', 'أسوان الجديدة', 'كوم أمبو', 'إدفو', 'دراو', 'نصر النوبة', 'أبو سمبل السياحية'],
  'البحر الأحمر': ['الغردقة', 'رأس غارب', 'سفاجا', 'القصير', 'مرسى علم', 'الشلاتين', 'حلايب'],
  'مطروح': ['مرسى مطروح', 'العلمين', 'العلمين الجديدة', 'الضبعة', 'النجيلة', 'سيدي براني', 'السلوم', 'سيوة'],
  'شمال سيناء': ['العريش', 'الشيخ زويد', 'رفح', 'بئر العبد', 'الحسنة', 'نخل'],
  'جنوب سيناء': ['الطور', 'شرم الشيخ', 'دهب', 'نويبع', 'طابا', 'سانت كاترين', 'رأس سدر', 'أبو رديس', 'أبو زنيمة'],
  'الوادي الجديد': ['الخارجة', 'الداخلة', 'الفرافرة', 'باريس', 'بلاط']
};

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use((req, res, next) => {
  const origSend = res.send.bind(res);
  res.send = function (body) {
    if (typeof body === 'string' && body.includes('</body>') && !body.includes('/js/lang.js')) {
      body = body.replace('</body>', '<script src="/js/lang.js"></script>\n</body>');
    }
    return origSend(body);
  };
  next();
});

const rateBuckets = new Map();
function createRateLimiter(windowMs, maxRequests, messageAr) {
  return (req, res, next) => {
    const ip = req.ip || req.connection?.remoteAddress || 'unknown';
    const key = `${req.path}:${ip}`;
    const now = Date.now();
    const entry = rateBuckets.get(key);

    if (!entry || now > entry.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (entry.count >= maxRequests) {
      return res.status(429).send(messageAr || 'تم تجاوز الحد المسموح من المحاولات، حاول بعد قليل.');
    }

    entry.count += 1;
    next();
  };
}

app.use(bodyParser.json({ limit: '6mb' }));
app.use(bodyParser.urlencoded({ extended: true, limit: '6mb' }));
app.use(express.static('public'));
app.set('view engine', 'ejs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'database.json');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

function saveAvatarFromBase64(base64Data) {
  if (!base64Data || typeof base64Data !== 'string') return null;
  const match = base64Data.match(/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i);
  if (!match) return null;
  if (base64Data.length > 4_500_000) return null;
  return base64Data;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const rawPass = String(password);

  if (storedHash.includes(':')) {
    const [salt, keyHex] = storedHash.split(':');
    if (!salt || !keyHex) return false;
    const derivedBuf = crypto.scryptSync(rawPass, salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derivedBuf.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, keyBuf);
  }

  const legacySha = crypto.createHash('sha256').update(rawPass).digest('hex');
  const a = Buffer.from(legacySha);
  const b = Buffer.from(storedHash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function signMemberCode(memberCode) {
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(String(memberCode)).digest('hex').slice(0, 24);
  return `${memberCode}.${sig}`;
}

function verifySignedMemberCode(cookieVal) {
  if (!cookieVal || typeof cookieVal !== 'string') return null;
  if (!cookieVal.includes('.')) return null;
  const [code, sig] = cookieVal.split('.');
  if (!code || !sig) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(code).digest('hex').slice(0, 24);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return code;
}

function getCookieOptions(maxAgeSeconds) {
  const isHttps = process.env.NODE_ENV === 'production' || Boolean(process.env.RAILWAY_ENVIRONMENT);
  const parts = ['Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

function loadDatabase() {
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        registeredUsers: parsed.registeredUsers || [],
        directMessages: parsed.directMessages || {},
        userOverrides: parsed.userOverrides || {},
        vipRequests: parsed.vipRequests || [],
        userReports: parsed.userReports || [],
        chatGroups: parsed.chatGroups || []
      };
    } catch (e) {
      console.error('Error reading DB:', e);
    }
  }
  return {
    registeredUsers: [],
    directMessages: {},
    userOverrides: {},
    vipRequests: [],
    userReports: [],
    chatGroups: []
  };
}

function saveDatabase() {
  fs.writeFileSync(
    DB_FILE,
    JSON.stringify({ registeredUsers, directMessages, userOverrides, vipRequests, userReports, chatGroups }, null, 2),
    'utf8'
  );
}

let { registeredUsers, directMessages, userOverrides, vipRequests, userReports, chatGroups } = loadDatabase();

function getDefaultQuiz(user) {
  const id = Number(user.id) || 1;
  return {
    finance: id % 2 === 0 ? 'مشاركة' : 'الزوج_مسؤول',
    work: user.preferences?.ambition === 'عالي' ? 'داعم_للعمل' : 'مرن_حسب_الظروف',
    housing: id % 3 === 0 ? 'قرب_الأهل' : 'مستقل_تماماً',
    conflict: user.preferences?.lifestyle === 'هادئ' ? 'حوار_هادئ' : 'مصارحة_فورية',
    familyRole: user.preferences?.family === 'تقليدي' ? 'تقليدي_واضح' : 'تشاركي_حديث',
    future: id % 2 === 0 ? 'استقرار_سريع' : 'تخطيط_تدريجي'
  };
}

function getAllUsers() {
  const combined = [...registeredUsers, ...initialUsers];
  return combined.map(u => {
    const ov = userOverrides[u.id] || {};
    return {
      ...u,
      verified: ov.verified !== undefined ? ov.verified : Boolean(u.verified),
      isVip: ov.isVip !== undefined ? ov.isVip : Boolean(u.isVip),
      isBanned: ov.isBanned !== undefined ? ov.isBanned : Boolean(u.isBanned),
      profileViews: ov.profileViews !== undefined ? ov.profileViews : (u.profileViews || (12 + (Number(u.id) % 35))),
      quiz: u.quiz || getDefaultQuiz(u),
      blockedUsers: u.blockedUsers || [],
      avatarPrivacy: u.avatarPrivacy || 'all'
    };
  });
}

const aiChats = {};
initialUsers.forEach(u => {
  aiChats[u.id] = [
    {
      sender: u.name,
      text: `أهلاً بك، أنا ${u.name} (عضوية ${u.memberCode}) - ${u.job} من ${u.city}. يسعدني التعارف الجاد والمحترم.`
    }
  ];
});

function parseCookies(req) {
  const list = {};
  const rc = req.headers?.cookie;
  if (!rc) return list;
  rc.split(';').forEach(cookie => {
    const parts = cookie.split('=');
    list[parts.shift().trim()] = decodeURIComponent(parts.join('='));
  });
  return list;
}

function getCurrentUser(req) {
  const cookies = parseCookies(req);
  const code = verifySignedMemberCode(cookies.mawadda_member);
  if (!code) return null;
  return getAllUsers().find(u => u.memberCode === code && u.isRealUser) || null;
}

function calculateSmartMatch(targetUser, viewer) {
  if (!viewer) {
    return { score: 78, reasons: ['توافق مبدئي في التوجه الجاد لبناء أسرة'] };
  }

  let points = 25;
  const reasons = [];

  if (targetUser.preferences.lifestyle === viewer.preferences.lifestyle) {
    points += 10;
    reasons.push(`نمط حياة متقارب (${targetUser.preferences.lifestyle})`);
  }
  if (targetUser.preferences.ambition === viewer.preferences.ambition) {
    points += 10;
    reasons.push(`نفس مستوى الطموح (${targetUser.preferences.ambition})`);
  }
  if (targetUser.preferences.family === viewer.preferences.family) {
    points += 10;
    reasons.push(`رؤية أسرية متوافقة (${targetUser.preferences.family})`);
  }

  const q1 = viewer.quiz || getDefaultQuiz(viewer);
  const q2 = targetUser.quiz || getDefaultQuiz(targetUser);

  if (q1.finance === q2.finance) { points += 8; reasons.push('التخطيط المالي'); }
  if (q1.work === q2.work) { points += 8; reasons.push('الرؤية حول العمل والأسرة'); }
  if (q1.housing === q2.housing) { points += 8; reasons.push('طبيعة السكن والاستقلال'); }
  if (q1.conflict === q2.conflict) { points += 8; reasons.push('أسلوب الحوار وإدارة الخلافات'); }
  if (q1.familyRole === q2.familyRole) { points += 7; reasons.push('توزيع المسؤوليات الأسرية'); }
  if (q1.future === q2.future) { points += 6; reasons.push('وتيرة التخطيط للمستقبل'); }

  const finalScore = Math.min(99, points);
  const summary =
    reasons.length >= 2
      ? `تتفقان بنسبة ${finalScore}% خاصة في ${reasons.slice(0, 3).join(' و')}.`
      : `توافق عام بنسبة ${finalScore}% مع فرصة جيدة للتفاهم بالحوار.`;

  return { score: finalScore, summary, reasons };
}

function canViewUserAvatar(targetUser, viewer, matchScore) {
  if (!targetUser.avatar) return false;
  if (!viewer || viewer.id === targetUser.id) return true;
  if (targetUser.avatarPrivacy === 'compatible') {
    return matchScore >= 75 || Boolean(viewer.isVip);
  }
  return true;
}

function isBlockedBetween(userA, userB) {
  if (!userA || !userB) return false;
  const aBlocks = userA.blockedUsers || [];
  const bBlocks = userB.blockedUsers || [];
  return aBlocks.includes(Number(userB.id)) || bBlocks.includes(Number(userA.id));
}

function isValidRealName(rawName) {
  const cleaned = (rawName || '').trim().replace(/\s+/g, ' ');
  const words = cleaned.split(' ');
  if (words.length < 2) return false;
  const lettersOnlyRegex = /^[\u0621-\u064Aa-zA-Z]{2,}$/;
  for (const w of words) {
    if (!lettersOnlyRegex.test(w)) return false;
    if (/^(.)\1+$/.test(w)) return false;
  }
  return true;
}

function isValidEgyptianMobile(phone) {
  const clean = String(phone || '').trim();
  return /^(010|011|012|015)\d{8}$/.test(clean);
}

function getConversationKey(id1, id2) {
  const a = Number(id1);
  const b = Number(id2);
  return a < b ? `${a}_${b}` : `${b}_${a}`;
}

function getInboxCount(userId) {
  let count = 0;
  Object.keys(directMessages).forEach(key => {
    const parts = key.split('_').map(Number);
    if (parts.includes(Number(userId))) {
      const msgs = directMessages[key] || [];
      if (msgs.length > 0 && msgs[msgs.length - 1].senderId !== Number(userId)) {
        count++;
      }
    }
  });
  return count;
}

function getTodayStartedChatsCount(user) {
  if (!user.dailyChats) return 0;
  const today = new Date().toISOString().slice(0, 10);
  if (user.dailyChats.date !== today) return 0;
  return (user.dailyChats.targets || []).length;
}

async function verifyTransferReceiptWithAI(receiptBase64, senderPhone, amount) {
  const apiKey = (process.env.GROQ_API_KEY || '').trim();
  if (!receiptBase64 || !receiptBase64.startsWith('data:image/')) {
    return { valid: false, confidence: 0, note: 'لم يتم إرفاق صورة إيصال صالحة.' };
  }

  if (!apiKey) {
    return { valid: true, confidence: 80, note: 'تم إرسال الإيصال للمراجعة الإدارية.' };
  }

  try {
    const modelsRes = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` }
    });
    const modelsData = await modelsRes.json();
    const visionModel =
      (modelsData.data || [])
        .map(m => m.id)
        .find(id => id.includes('vision') || id.includes('maverick') || id.includes('scout')) ||
      'meta-llama/llama-4-scout-17b-16e-instruct';

    const aiRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: visionModel,
        temperature: 0.1,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: `أنت مدقق مالي لمحافظ الدفع الإلكتروني في مصر (فودافون كاش / اتصالات كاش).
الرقم المستلم المطلوب: ${VODAFONE_ETISALAT_WALLET}
المبلغ المطلوب لباقة VIP: ${amount || '199'} جنيه.
رقم محفظة المرسل المدخل: ${senderPhone || 'غير مذكور'}.
افحص الصورة المرفقة بدقة: هل تبدو كإيصال أو لقطة شاشة لتحويل مالي/محفظة إلكترونية؟
أجب بصيغة JSON فقط بدون أي نص إضافي بهذا الشكل:
{"isReceipt": true أو false, "confidence": رقم من 0 إلى 100, "reason": "شرح مختصر بالعربية"}`
              },
              {
                type: 'image_url',
                image_url: { url: receiptBase64 }
              }
            ]
          }
        ]
      })
    });

    const data = await aiRes.json();
    const rawText = data.choices?.[0]?.message?.content || '';
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      const conf = Number(parsed.confidence) || 75;
      return {
        valid: Boolean(parsed.isReceipt) && conf >= 45,
        confidence: conf,
        note: parsed.reason || 'تم إرسال الإيصال للمراجعة الإدارية.'
      };
    }

    return { valid: true, confidence: 75, note: 'تم إرسال الطلب للمراجعة الإدارية.' };
  } catch (err) {
    console.error('Receipt verification error:', err);
    return { valid: true, confidence: 70, note: 'تم إرسال الإيصال للمراجعة الإدارية.' };
  }
}

async function getAvailableModel(apiKey) {
  const res = await fetch('https://api.groq.com/openai/v1/models', {
    headers: { Authorization: `Bearer ${apiKey}` }
  });
  const data = await res.json();
  if (!res.ok || !data.data) return 'llama-3.1-8b-instant';
  const chatModels = data.data
    .map(m => m.id)
    .filter(id => !id.includes('whisper') && !id.includes('guard') && !id.includes('tts'));
  const preferred = chatModels.find(id => id.includes('70b') || id.includes('llama') || id.includes('qwen') || id.includes('gpt'));
  return preferred || chatModels[0] || 'llama-3.1-8b-instant';
}

function requireAuth(req, res, next) {
  const user = getCurrentUser(req);
  if (!user) return res.redirect('/login');
  if (user.isBanned) {
    res.setHeader('Set-Cookie', `mawadda_member=; ${getCookieOptions(0)}`);
    return res.render('login', {
      currentUser: null,
      errorMsg: 'تم إيقاف هذا الحساب من قِبل إدارة المنصة لمخالفة شروط الاستخدام الجاد.'
    });
  }
  req.currentUser = user;
  req.inboxCount = getInboxCount(user.id);
  next();
}

app.get('/login', (req, res) => {
  const existingUser = getCurrentUser(req);
  res.render('login', { currentUser: existingUser, errorMsg: null });
});

app.post('/signin', createRateLimiter(15 * 60 * 1000, 15, 'محاولات تسجيل دخول كثيرة، انتظر 15 دقيقة.'), (req, res) => {
  const identifier = (req.body.identifier || '').trim().replace(/\s+/g, ' ');
  const password = (req.body.password || '').trim();

  if (!identifier || !password) {
    return res.render('login', {
      currentUser: null,
      errorMsg: 'يرجى إدخال الاسم أو رقم العضوية والرقم السري.'
    });
  }

  const found = getAllUsers().find(
    u =>
      u.isRealUser &&
      (u.name === identifier || u.memberCode.toUpperCase() === identifier.toUpperCase())
  );

  if (!found || !verifyPassword(password, found.passwordHash)) {
    return res.render('login', {
      currentUser: null,
      errorMsg: 'خطأ في الاسم أو رقم العضوية أو الرقم السري، يرجى التحقق والمحاولة مرة أخرى.'
    });
  }

  if (found.isBanned) {
    return res.render('login', {
      currentUser: null,
      errorMsg: 'هذا الحساب موقوف حالياً من قِبل الإدارة.'
    });
  }

  res.setHeader('Set-Cookie', `mawadda_member=${encodeURIComponent(signMemberCode(found.memberCode))}; ${getCookieOptions(31536000)}`);
  res.redirect('/');
});

app.post('/login', createRateLimiter(60 * 60 * 1000, 10, 'تم تجاوز حد إنشاء الحسابات من هذا الجهاز مؤقتاً.'), (req, res) => {
  const alreadyRegistered = getCurrentUser(req);
  if (alreadyRegistered) {
    return res.render('login', {
      currentUser: alreadyRegistered,
      errorMsg: `أنت مسجل بالفعل برقم العضوية (${alreadyRegistered.memberCode}) ولا يمكنك إنشاء أكثر من حساب.`
    });
  }

  const password = (req.body.password || '').trim();
  if (password.length < 4) {
    return res.render('login', {
      currentUser: null,
      errorMsg: 'يرجى إدخال كلمة سر مكونة من 4 أحرف أو أرقام على الأقل.'
    });
  }

  const rawName = (req.body.name || '').trim().replace(/\s+/g, ' ');
  if (!isValidRealName(rawName)) {
    return res.render('login', {
      currentUser: null,
      errorMsg: 'يرجى إدخال اسم حقيقي ثنائي على الأقل (بدون أرقام أو حروف مفردة).'
    });
  }

  const duplicateName = registeredUsers.find(u => u.name === rawName);
  if (duplicateName) {
    return res.render('login', {
      currentUser: null,
      errorMsg: `هذا الاسم مسجل بالفعل برقم عضوية (${duplicateName.memberCode}). سجل الدخول بالرقم السري.`
    });
  }

  const governorate = (req.body.governorate || '').trim();
  const cityName = (req.body.cityName || '').trim();
  const validCities = GOVERNORATE_CITIES[governorate] || [];
  if (!governorate || !validCities.includes(cityName)) {
    return res.render('login', {
      currentUser: null,
      errorMsg: 'يرجى اختيار المحافظة ثم اختيار المدينة / المركز من القائمة.'
    });
  }

  const newId = 100 + registeredUsers.length + 1;
  const memberCode = `MW-${1000 + newId}`;
  const fullCity = `${governorate} - ${cityName}`;
  const avatarUrl = saveAvatarFromBase64(req.body.avatarBase64);

  const newUser = {
    id: newId,
    memberCode,
    email: '',
    passwordHash: hashPassword(password),
    avatar: avatarUrl,
    avatarPrivacy: req.body.avatarPrivacy === 'compatible' ? 'compatible' : 'all',
    verified: true,
    isVip: false,
    isBanned: false,
    isRealUser: true,
    name: rawName,
    age: Math.min(75, Math.max(18, parseInt(req.body.age, 10) || 25)),
    gender: req.body.gender === 'أنثى' ? 'أنثى' : 'ذكر',
    seeking: req.body.seeking === 'ذكر' ? 'ذكر' : 'أنثى',
    city: fullCity,
    job: (req.body.job || '').trim().slice(0, 80),
    bio: (req.body.bio || '').trim().slice(0, 400) || 'عضو حقيقي موثق، أبحث عن شريك حياة جاد لبناء أسرة مستقرة.',
    personality: 'عضو حقيقي مسجل في المنصة يبحث عن التوافق والاستقرار.',
    preferences: {
      lifestyle: req.body.lifestyle || 'متوازن',
      ambition: req.body.ambition || 'متوسط',
      family: req.body.family || 'تقليدي'
    },
    quiz: null,
    blockedUsers: [],
    registeredAt: new Date().toLocaleString('ar-EG'),
    dailyChats: { date: new Date().toISOString().slice(0, 10), targets: [] }
  };

  registeredUsers.unshift(newUser);
  saveDatabase();

  res.setHeader('Set-Cookie', `mawadda_member=${encodeURIComponent(signMemberCode(newUser.memberCode))}; ${getCookieOptions(31536000)}`);
  res.redirect('/quiz');
});

app.post('/profile/avatar', requireAuth, (req, res) => {
  const realRecord = registeredUsers.find(u => u.id === req.currentUser.id);
  const newAvatarUrl = saveAvatarFromBase64(req.body.avatarBase64);
  if (realRecord) {
    if (newAvatarUrl) realRecord.avatar = newAvatarUrl;
    if (req.body.removeAvatar === '1') realRecord.avatar = null;
    if (req.body.avatarPrivacy === 'compatible' || req.body.avatarPrivacy === 'all') {
      realRecord.avatarPrivacy = req.body.avatarPrivacy;
    }
    saveDatabase();
  }
  res.redirect(`/profile/${req.currentUser.id}?privacySaved=1`);
});

app.post('/user/block/:id', requireAuth, (req, res) => {
  const targetId = Number(req.params.id);
  const realRecord = registeredUsers.find(u => u.id === req.currentUser.id);
  if (realRecord && targetId && targetId !== req.currentUser.id) {
    if (!realRecord.blockedUsers) realRecord.blockedUsers = [];
    if (realRecord.blockedUsers.includes(targetId)) {
      realRecord.blockedUsers = realRecord.blockedUsers.filter(id => id !== targetId);
    } else {
      realRecord.blockedUsers.push(targetId);
    }
    saveDatabase();
  }
  res.redirect('/');
});

app.post('/user/report/:id', requireAuth, createRateLimiter(15 * 60 * 1000, 10, 'تم إرسال عدة بلاغات مؤخراً.'), (req, res) => {
  const targetId = Number(req.params.id);
  const targetUser = getAllUsers().find(u => u.id === targetId);
  const reason = (req.body.reason || 'مخالفة شروط التعارف الجاد').trim().slice(0, 300);

  if (targetUser && targetId !== req.currentUser.id) {
    userReports.unshift({
      id: 'REP-' + Date.now(),
      reporterId: req.currentUser.id,
      reporterName: req.currentUser.name,
      reporterCode: req.currentUser.memberCode,
      targetId: targetUser.id,
      targetName: targetUser.name,
      targetCode: targetUser.memberCode,
      reason,
      status: 'open',
      createdAt: new Date().toLocaleString('ar-EG')
    });
    saveDatabase();
  }
  res.redirect(`/profile/${targetId}?reported=1`);
});

app.get('/logout', (req, res) => {
  res.setHeader('Set-Cookie', `mawadda_member=; ${getCookieOptions(0)}`);
  res.redirect('/login');
});

app.get('/', requireAuth, (req, res) => {
  const currentUser = req.currentUser;
  const allActiveUsers = getAllUsers().filter(
    u => u.id !== currentUser.id && !u.isBanned && !isBlockedBetween(currentUser, u)
  );

  const governoratesSet = new Set();
  allActiveUsers.forEach(u => {
    const gov = (u.city || '').split('-')[0].trim();
    if (gov) governoratesSet.add(gov);
  });

  const usersWithMatch = allActiveUsers.map(u => {
    const match = calculateSmartMatch(u, currentUser);
    const showAvatar = canViewUserAvatar(u, currentUser, match.score);
    return {
      ...u,
      avatar: showAvatar ? u.avatar : null,
      avatarHiddenByPrivacy: Boolean(u.avatar && !showAvatar),
      matchScore: match.score,
      matchSummary: match.summary,
      governorate: (u.city || '').split('-')[0].trim()
    };
  });

  res.render('index', {
    users: usersWithMatch,
    governorates: Array.from(governoratesSet),
    currentUser,
    inboxCount: req.inboxCount,
    quizSaved: req.query.quizSaved === '1'
  });
});

app.get('/quiz', requireAuth, (req, res) => {
  res.render('quiz', {
    currentUser: req.currentUser,
    inboxCount: req.inboxCount,
    saved: req.query.saved === '1'
  });
});

app.post('/quiz', requireAuth, (req, res) => {
  const realRecord = registeredUsers.find(u => u.id === req.currentUser.id);
  if (realRecord) {
    realRecord.quiz = {
      finance: req.body.finance || 'مشاركة',
      work: req.body.work || 'مرن_حسب_الظروف',
      housing: req.body.housing || 'مستقل_تماماً',
      conflict: req.body.conflict || 'حوار_هادئ',
      familyRole: req.body.familyRole || 'تشاركي_حديث',
      future: req.body.future || 'تخطيط_تدريجي'
    };
    saveDatabase();
  }
  res.redirect('/?quizSaved=1');
});

app.get('/groups', requireAuth, (req, res) => {
  const uid = Number(req.currentUser.id);
  const availableGroups = chatGroups.filter(g => {
    if (g.status === 'suspended') return false;
    if (g.privacy === 'friends') {
      return g.creatorId === uid || (g.members || []).includes(uid);
    }
    return true;
  });

  const availableFriends = getAllUsers()
    .filter(u => u.id !== uid && !u.isBanned && !isBlockedBetween(req.currentUser, u))
    .slice(0, 60);

  res.render('groups', {
    currentUser: req.currentUser,
    inboxCount: req.inboxCount,
    groups: availableGroups,
    availableFriends,
    created: req.query.created === '1',
    errorMsg: req.query.err ? decodeURIComponent(req.query.err) : null
  });
});

app.post('/groups/create', requireAuth, createRateLimiter(15 * 60 * 1000, 10, 'محاولات إنشاء مجموعات كثيرة، انتظر قليلاً.'), (req, res) => {
  const title = (req.body.title || '').trim().slice(0, 80);
  const topic = (req.body.topic || '').trim().slice(0, 240);
  const privacy = req.body.privacy === 'public' ? 'public' : 'friends';

  if (title.length < 3) {
    return res.redirect('/groups?err=' + encodeURIComponent('يرجى كتابة اسم واضح للمجموعة.'));
  }

  let rawInvited = req.body.invitedIds || [];
  if (!Array.isArray(rawInvited)) rawInvited = [rawInvited];
  const memberSet = new Set([Number(req.currentUser.id)]);
  rawInvited.forEach(idVal => {
    const num = Number(idVal);
    if (num) memberSet.add(num);
  });

  chatGroups.unshift({
    id: 'GRP-' + Date.now(),
    title,
    topic: topic || 'مجموعة محادثة وتعارف جاد مع الأصدقاء تحت إشراف الإدارة',
    privacy,
    creatorId: Number(req.currentUser.id),
    creatorName: req.currentUser.name,
    creatorCode: req.currentUser.memberCode,
    members: Array.from(memberSet),
    messages: [],
    status: 'approved',
    createdAt: new Date().toLocaleString('ar-EG')
  });
  saveDatabase();
  res.redirect('/groups?created=1');
});

app.post('/groups/:id/invite', requireAuth, (req, res) => {
  const grp = chatGroups.find(g => g.id === req.params.id && g.creatorId === Number(req.currentUser.id));
  const friendId = Number(req.body.friendId);
  if (grp && friendId && !grp.members.includes(friendId)) {
    grp.members.push(friendId);
    saveDatabase();
  }
  res.redirect('/groups');
});

app.post('/groups/:id/join', requireAuth, (req, res) => {
  const grp = chatGroups.find(g => g.id === req.params.id && g.status !== 'suspended' && g.privacy !== 'friends');
  if (grp && !grp.members.includes(Number(req.currentUser.id))) {
    grp.members.push(Number(req.currentUser.id));
    saveDatabase();
  }
  res.redirect('/groups');
});

app.post('/groups/:id/message', requireAuth, createRateLimiter(60 * 1000, 35, 'تم إرسال رسائل كثيرة في المجموعة.'), (req, res) => {
  const uid = Number(req.currentUser.id);
  const grp = chatGroups.find(g => g.id === req.params.id && g.status !== 'suspended');
  const text = (req.body.message || '').trim().slice(0, 1000);
  if (!grp || !text) return res.redirect('/groups');

  if (grp.privacy === 'friends' && grp.creatorId !== uid && !(grp.members || []).includes(uid)) {
    return res.redirect('/groups');
  }

  if (!grp.members.includes(uid)) {
    grp.members.push(uid);
  }
  grp.messages.push({
    id: 'MSG-' + Date.now(),
    senderId: uid,
    senderName: req.currentUser.name,
    senderCode: req.currentUser.memberCode,
    text,
    time: new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
  });
  saveDatabase();
  res.redirect('/groups');
});

app.get('/vip', requireAuth, (req, res) => {
  const usedToday = getTodayStartedChatsCount(req.currentUser);
  const myRequests = vipRequests.filter(r => r.userId === req.currentUser.id);
  res.render('vip', {
    currentUser: req.currentUser,
    inboxCount: req.inboxCount,
    usedToday,
    walletNumber: VODAFONE_ETISALAT_WALLET,
    myRequests,
    submitted: req.query.submitted === '1',
    errorMsg: req.query.err ? decodeURIComponent(req.query.err) : null
  });
});

app.post('/vip/submit-receipt', requireAuth, createRateLimiter(15 * 60 * 1000, 10, 'محاولات رفع إيصال كثيرة، انتظر قليلاً.'), async (req, res) => {
  const senderPhone = (req.body.senderPhone || '').trim();
  const amount = '199';
  const receiptBase64 = saveAvatarFromBase64((req.body.receiptBase64 || '').trim());

  if (!isValidEgyptianMobile(senderPhone)) {
    return res.redirect(
      '/vip?err=' +
        encodeURIComponent('يرجى إدخال رقم موبايل مصري صحيح مكون من 11 رقماً يبدأ بـ 010 أو 011 أو 012 أو 015.')
    );
  }

  if (!receiptBase64) {
    return res.redirect('/vip?err=' + encodeURIComponent('يرجى رفع صورة واضحة لإيصال التحويل على الرقم الموضح.'));
  }

  const checkResult = await verifyTransferReceiptWithAI(receiptBase64, senderPhone, amount);

  if (!checkResult.valid) {
    return res.redirect(
      '/vip?err=' +
        encodeURIComponent('تعذر قبول صورة الإيصال، يرجى رفع صورة واضحة لإيصال التحويل.')
    );
  }

  const requestItem = {
    id: 'VIP-' + Date.now(),
    userId: req.currentUser.id,
    userName: req.currentUser.name,
    memberCode: req.currentUser.memberCode,
    senderPhone,
    walletTarget: VODAFONE_ETISALAT_WALLET,
    amount,
    receiptImage: receiptBase64,
    aiVerified: true,
    aiConfidence: checkResult.confidence,
    aiNote: checkResult.note,
    status: 'pending',
    createdAt: new Date().toLocaleString('ar-EG')
  };

  vipRequests.unshift(requestItem);
  saveDatabase();

  res.redirect('/vip?submitted=1');
});

app.get('/admin', (req, res) => {
  const currentUser = getCurrentUser(req);
  return res.render('admin', {
    authenticated: false,
    errorMsg: req.query.err ? 'كلمة سر الإدارة غير صحيحة، يرجى المحاولة مرة أخرى.' : null,
    currentUser
  });
});

app.post('/admin/login', createRateLimiter(15 * 60 * 1000, 8, 'محاولات دخول الإدارة كثيرة جداً، انتظر 15 دقيقة.'), (req, res) => {
  const pass = (req.body.adminPassword || '').trim();
  const a = Buffer.from(pass);
  const b = Buffer.from(ADMIN_SECRET);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.redirect('/admin?err=1');
  }

  const currentUser = getCurrentUser(req);
  const allUsers = getAllUsers().map(({ passwordHash, ...safeUser }) => safeUser);
  const recentRegisteredUsers = allUsers.filter(u => u.isRealUser);
  const realCount = recentRegisteredUsers.length;
  const vipCount = allUsers.filter(u => u.isVip).length;
  const bannedCount = allUsers.filter(u => u.isBanned).length;
  const totalConversations = Object.keys(directMessages).length + Object.keys(aiChats).length;
  const pendingVipCount = vipRequests.filter(r => r.status === 'pending').length;
  const openReportsCount = userReports.filter(r => r.status === 'open').length;
  const pendingGroupsCount = chatGroups.filter(g => g.status === 'pending').length;

  const govCounts = {};
  allUsers.forEach(u => {
    const gov = (u.city || 'غير محدد').split('-')[0].trim();
    govCounts[gov] = (govCounts[gov] || 0) + 1;
  });
  const topGovernorates = Object.entries(govCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  res.render('admin', {
    authenticated: true,
    adminSecretToken: pass,
    errorMsg: null,
    currentUser,
    walletNumber: VODAFONE_ETISALAT_WALLET,
    stats: {
      totalUsers: allUsers.length,
      realCount,
      vipCount,
      bannedCount,
      totalConversations,
      pendingVipCount,
      openReportsCount,
      pendingGroupsCount
    },
    topGovernorates,
    recentRegisteredUsers,
    vipRequests,
    userReports,
    chatGroups,
    users: allUsers
  });
});

function verifyAdminSecretBody(req) {
  const pass = String(req.body?.adminPassword || '').trim();
  const a = Buffer.from(pass);
  const b = Buffer.from(ADMIN_SECRET);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

app.get('/admin/logout', (req, res) => {
  res.redirect('/admin');
});

app.post('/admin/vip-request', (req, res) => {
  if (!verifyAdminSecretBody(req)) return res.status(403).send('غير مصرح');
  const { requestId, decision } = req.body;
  const reqIndex = vipRequests.findIndex(r => r.id === requestId);
  if (reqIndex !== -1) {
    const reqObj = vipRequests[reqIndex];
    if (decision === 'approve') {
      reqObj.status = 'approved';
      const uid = Number(reqObj.userId);
      if (!userOverrides[uid]) userOverrides[uid] = {};
      userOverrides[uid].isVip = true;
      const realRecord = registeredUsers.find(u => u.id === uid);
      if (realRecord) realRecord.isVip = true;
    } else if (decision === 'reject') {
      reqObj.status = 'rejected';
    } else if (decision === 'deleteImage') {
      reqObj.receiptImage = null;
      reqObj.imageDeletedByAdmin = true;
    } else if (decision === 'deleteRequest') {
      vipRequests.splice(reqIndex, 1);
    }
    saveDatabase();
  }
  res.redirect('/admin');
});

app.post('/admin/group-action', (req, res) => {
  if (!verifyAdminSecretBody(req)) return res.status(403).send('غير مصرح');
  const { groupId, messageId, decision } = req.body;
  const grpIndex = chatGroups.findIndex(g => g.id === groupId);
  if (grpIndex !== -1) {
    const grp = chatGroups[grpIndex];
    if (decision === 'approve') grp.status = 'approved';
    else if (decision === 'suspend') grp.status = 'suspended';
    else if (decision === 'delete') chatGroups.splice(grpIndex, 1);
    else if (decision === 'deleteMessage' && messageId) {
      grp.messages = (grp.messages || []).filter(m => m.id !== messageId);
    }
    saveDatabase();
  }
  res.redirect('/admin');
});

app.post('/admin/report-action', (req, res) => {
  if (!verifyAdminSecretBody(req)) return res.status(403).send('غير مصرح');
  const { reportId, decision } = req.body;
  const idx = userReports.findIndex(r => r.id === reportId);
  if (idx !== -1) {
    if (decision === 'resolve') {
      userReports[idx].status = 'resolved';
    } else if (decision === 'banTarget') {
      const targetId = Number(userReports[idx].targetId);
      if (!userOverrides[targetId]) userOverrides[targetId] = {};
      userOverrides[targetId].isBanned = true;
      userReports[idx].status = 'resolved';
    } else if (decision === 'delete') {
      userReports.splice(idx, 1);
    }
    saveDatabase();
  }
  res.redirect('/admin');
});

app.post('/admin/action', (req, res) => {
  if (!verifyAdminSecretBody(req)) return res.status(403).send('غير مصرح');
  const targetId = Number(req.body.userId);
  const action = req.body.action;

  if (!userOverrides[targetId]) userOverrides[targetId] = {};
  const target = getAllUsers().find(u => u.id === targetId);
  if (target) {
    if (action === 'toggleVerify') userOverrides[targetId].verified = !target.verified;
    if (action === 'toggleVip') userOverrides[targetId].isVip = !target.isVip;
    if (action === 'toggleBan') userOverrides[targetId].isBanned = !target.isBanned;
    saveDatabase();
  }
  res.redirect('/admin');
});

app.get('/inbox', requireAuth, (req, res) => {
  const currentUser = req.currentUser;
  const allUsers = getAllUsers();
  const conversations = [];

  Object.keys(directMessages).forEach(key => {
    const parts = key.split('_').map(Number);
    if (parts.includes(currentUser.id)) {
      const otherId = parts[0] === currentUser.id ? parts[1] : parts[0];
      const otherUser = allUsers.find(u => u.id === otherId);
      const msgs = directMessages[key] || [];
      if (otherUser && !isBlockedBetween(currentUser, otherUser) && msgs.length > 0) {
        conversations.push({
          otherUser,
          lastMessage: msgs[msgs.length - 1],
          unread: msgs[msgs.length - 1].senderId !== currentUser.id
        });
      }
    }
  });

  res.render('inbox', { currentUser, conversations, inboxCount: req.inboxCount });
});

app.get('/profile/:id', requireAuth, (req, res) => {
  const currentUser = req.currentUser;
  const targetUser = getAllUsers().find(u => u.id == req.params.id);
  if (!targetUser || targetUser.isBanned || isBlockedBetween(currentUser, targetUser)) return res.redirect('/');

  if (targetUser.id !== currentUser.id) {
    if (!userOverrides[targetUser.id]) userOverrides[targetUser.id] = {};
    userOverrides[targetUser.id].profileViews = (targetUser.profileViews || 15) + 1;
    saveDatabase();
  }

  const match = calculateSmartMatch(targetUser, currentUser);
  const showAvatar = canViewUserAvatar(targetUser, currentUser, match.score);
  const safeTargetUser = {
    ...targetUser,
    avatar: showAvatar ? targetUser.avatar : null,
    avatarHiddenByPrivacy: Boolean(targetUser.avatar && !showAvatar)
  };

  res.render('profile', {
    targetUser: safeTargetUser,
    currentUser,
    matchScore: match.score,
    matchSummary: match.summary,
    matchReasons: match.reasons,
    reported: req.query.reported === '1',
    privacySaved: req.query.privacySaved === '1',
    inboxCount: req.inboxCount
  });
});

app.get('/chat/:id', requireAuth, (req, res) => {
  const currentUser = req.currentUser;
  const targetUser = getAllUsers().find(u => u.id == req.params.id);
  if (!targetUser || targetUser.isBanned || isBlockedBetween(currentUser, targetUser)) return res.redirect('/');

  const realRecord = registeredUsers.find(u => u.id === currentUser.id);
  const today = new Date().toISOString().slice(0, 10);
  if (realRecord) {
    if (!realRecord.dailyChats || realRecord.dailyChats.date !== today) {
      realRecord.dailyChats = { date: today, targets: [] };
    }
    const alreadyOpened = realRecord.dailyChats.targets.includes(targetUser.id);
    if (!currentUser.isVip && !alreadyOpened && realRecord.dailyChats.targets.length >= 3) {
      return res.redirect('/vip?limit=1');
    }
    if (!alreadyOpened) {
      realRecord.dailyChats.targets.push(targetUser.id);
      saveDatabase();
    }
  }

  const match = calculateSmartMatch(targetUser, currentUser);
  const showAvatar = canViewUserAvatar(targetUser, currentUser, match.score);
  const safeTargetUser = {
    ...targetUser,
    avatar: showAvatar ? targetUser.avatar : null
  };

  if (targetUser.isRealUser) {
    const convKey = getConversationKey(currentUser.id, targetUser.id);
    const messages = (directMessages[convKey] || []).map(m => ({
      sender: m.senderName,
      text: m.text,
      time: m.time
    }));
    return res.render('chat', {
      targetUser: safeTargetUser,
      messages,
      currentUser,
      matchScore: match.score,
      inboxCount: req.inboxCount
    });
  }

  const messages = aiChats[targetUser.id] || [];
  res.render('chat', {
    targetUser: safeTargetUser,
    messages,
    currentUser,
    matchScore: match.score,
    inboxCount: req.inboxCount
  });
});

app.get('/api/direct-messages/:id', requireAuth, (req, res) => {
  const currentUser = req.currentUser;
  const targetUser = getAllUsers().find(u => u.id == req.params.id);
  if (!targetUser || !targetUser.isRealUser || isBlockedBetween(currentUser, targetUser)) return res.json({ messages: [] });

  const convKey = getConversationKey(currentUser.id, targetUser.id);
  const messages = (directMessages[convKey] || []).map(m => ({
    sender: m.senderName,
    text: m.text
  }));
  res.json({ messages });
});

app.post('/api/user-chat/:id', requireAuth, createRateLimiter(60 * 1000, 40, 'تم إرسال رسائل كثيرة جداً في وقت قصير.'), async (req, res) => {
  try {
    const currentUser = req.currentUser;
    const targetUser = getAllUsers().find(u => u.id == req.params.id);
    if (!targetUser || isBlockedBetween(currentUser, targetUser)) return res.status(404).json({ reply: 'العضو غير متاح' });

    const { message } = req.body;
    if (!message || !message.trim()) return res.status(400).json({ reply: 'الرسالة فارغة' });
    const cleanMessage = message.trim().slice(0, 1500);

    if (targetUser.isRealUser) {
      const convKey = getConversationKey(currentUser.id, targetUser.id);
      if (!directMessages[convKey]) directMessages[convKey] = [];
      directMessages[convKey].push({
        senderId: currentUser.id,
        senderName: currentUser.name,
        text: cleanMessage,
        time: new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
      });
      saveDatabase();
      return res.json({ isDirectRealUser: true, delivered: true });
    }

    if (!aiChats[targetUser.id]) aiChats[targetUser.id] = [];
    aiChats[targetUser.id].push({ sender: currentUser.name, text: cleanMessage });

    const apiKey = (process.env.GROQ_API_KEY || '').trim();
    if (!apiKey) return res.status(500).json({ reply: 'مفتاح GROQ_API_KEY غير موجود' });

    const activeModel = await getAvailableModel(apiKey);

    const personaPrompt = `
      أنت تتقمص دور إنسان حقيقي مسجل في "منصة مودة" للزواج الجاد، ولست مساعداً آلياً أبداً.
      بياناتك الشخصية الحقيقية:
- الاسم: ${targetUser.name} | رقم العضوية: ${targetUser.memberCode}
- النوع: ${targetUser.gender} | تبحث عن شريك: ${targetUser.seeking}
- العمر: ${targetUser.age} سنة | المدينة: ${targetUser.city} | الوظيفة: ${targetUser.job}
- نبذة عنك: ${targetUser.bio}
- طباعك: ${targetUser.personality}
- تفضيلاتك: نمط الحياة (${targetUser.preferences.lifestyle})، الطموح (${targetUser.preferences.ambition})، التوجه الأسري (${targetUser.preferences.family}).

      بيانات الشخص الذي يكلمك الآن:
- الاسم: ${currentUser.name} (${currentUser.gender}، ${currentUser.age} سنة، ${currentUser.job} من ${currentUser.city}، رقم عضويته ${currentUser.memberCode}).

      قواعد التحدث:
1. تحدث بضمير المتكلم ("أنا") بصفتك ${targetUser.name} باللهجة المصرية المهذبة والطبيعية.
2. لا تقل أبداً أنك ذكاء اصطناعي أو نموذج لغوي.
3. تفاعل مع ${currentUser.name} بواقعية، اسأله عن نفسه وتوقعاته في الزواج، وعبّر عن رأيك حسب شخصيتك.
4. اجعل ردودك طبيعية ومختصرة (من سطرين إلى 4 أسطر) مثل شات التعارف الجاد الحقيقي.
    `;

    const conversationHistory = aiChats[targetUser.id].slice(-20).map(m => ({
      role: m.sender === targetUser.name ? 'assistant' : 'user',
      content: m.text
    }));

    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: activeModel,
        messages: [{ role: 'system', content: personaPrompt }, ...conversationHistory],
        temperature: 0.75
      })
    });

    const data = await response.json();
    const aiReply = data.choices?.[0]?.message?.content || 'أهلاً بك، ممكن توضح كلامك أكتر؟';
    aiChats[targetUser.id].push({ sender: targetUser.name, text: aiReply });
    res.json({ reply: aiReply });
  } catch (error) {
    res.status(500).json({ reply: 'حدث خطأ في الاتصال، حاول مرة أخرى.' });
  }
});

app.post('/api/bot-chat', createRateLimiter(60 * 1000, 25, 'تم تجاوز حد رسائل المساعد الذكي مؤقتاً.'), async (req, res) => {
  try {
    const currentUser = getCurrentUser(req);
    const apiKey = (process.env.GROQ_API_KEY || '').trim();
    if (!apiKey) return res.status(500).json({ reply: 'مفتاح GROQ_API_KEY غير موجود' });

    const { history } = req.body;
    if (!Array.isArray(history)) return res.status(400).json({ reply: 'صيغة المحادثة غير صحيحة' });

    const activeModel = await getAvailableModel(apiKey);

    const usersSummary = getAllUsers()
      .filter(u => (!currentUser || (u.id !== currentUser.id && !isBlockedBetween(currentUser, u))) && !u.isBanned)
      .slice(0, 60)
      .map(u => ({
        id: u.id,
        memberCode: u.memberCode,
        name: u.name,
        age: u.age,
        gender: u.gender,
        seeking: u.seeking,
        city: u.city,
        job: u.job,
        match: calculateSmartMatch(u, currentUser).score + '%'
      }));

    const systemInstruction = `
      أنت "أستاذ كريم"، المستشار الذكي في "منصة مودة" للزواج الجاد.
      المستخدم الحالي: ${currentUser ? `${currentUser.name} (${currentUser.gender}، يبحث عن ${currentUser.seeking}، عضوية ${currentUser.memberCode})` : 'زائر جديد في صفحة الدخول'}.
      تحدث بود وذكاء وصراحة باللهجة المصرية المهذبة، ورد باختصار ووضوح يناسب نافذة المساعد العائمة.
- نبه بلطف على الكلام العشوائي غير المفهوم، وارفض بلباقة الطلبات غير المنطقية أو المخالفة للزواج الجاد.
- إذا سأل عن أعضاء أو ترشيحات، رشّح له من هذه القائمة بالاسم ورقم العضوية ونسبة التوافق:
        ${JSON.stringify(usersSummary)}
- ضع بعد كل مرشح هذا الكود بالضبط ليظهر له زر فتح البروفايل: [PROFILE_LINK:ID]
    `;

    const formattedMessages = [
      { role: 'system', content: systemInstruction },
      ...history.slice(-16).map(msg => ({
        role: msg.role === 'model' ? 'assistant' : 'user',
        content: String(msg.parts?.[0]?.text || '').slice(0, 1500)
      }))
    ];

    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: activeModel,
        messages: formattedMessages,
        temperature: 0.7
      })
    });

    const data = await response.json();
    const replyText = data.choices?.[0]?.message?.content || 'عذراً، لم أستطع تكوين رد حالياً.';
    res.json({ reply: replyText });
  } catch (error) {
    res.status(500).json({ reply: `حدث خطأ: ${error.message}` });
  }
});

app.use((err, req, res, next) => {
  console.error('EXPRESS ERROR:', err && err.stack ? err.stack : err);
  res.status(500).send('حدث خطأ أثناء معالجة الطلب.');
});

app.listen(PORT, () => {
  console.log(`Mawadda Tech running on port ${PORT}`);
});