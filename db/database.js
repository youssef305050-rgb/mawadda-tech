const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const initialUsers = require('../usersData');
const { getDefaultQuiz } = require('../services/matchingEngine');
const { SEED_COUNSELORS, buildInitialSlots, SEED_PROVIDERS } = require('../data/seedCatalog');

const ROOT_DIR = path.join(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT_DIR, 'data');
const DB_FILE = path.join(DATA_DIR, 'database.json');
const AVATARS_DIR = path.join(ROOT_DIR, 'public', 'uploads', 'avatars');
const PRIVATE_DIR = path.join(ROOT_DIR, 'private_uploads');
const PRIVATE_KYC_DIR = path.join(PRIVATE_DIR, 'kyc');
const PRIVATE_RECEIPTS_DIR = path.join(PRIVATE_DIR, 'receipts');

[DATA_DIR, AVATARS_DIR, PRIVATE_KYC_DIR, PRIVATE_RECEIPTS_DIR].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

function createDefaultState() {
  return {
    counters: {
      userId: 101,
      vipId: 1,
      reportId: 1,
      flagId: 1,
      kycId: 1,
      dmId: 1,
      groupMsgId: 1,
      counselingBookingId: 1,
      serviceBookingId: 1,
      serviceReviewId: 1,
      providerId: SEED_PROVIDERS.length + 1,
      counselorId: SEED_COUNSELORS.length + 1,
      auditId: 1,
      loginLogId: 1
    },
    registeredUsers: [],
    directMessages: {},
    userOverrides: {},
    vipRequests: [],
    userReports: [],
    chatGroups: [],
    kycRequests: [],
    guardians: {},
    moderationFlags: [],
    counselors: SEED_COUNSELORS.map(c => ({ ...c })),
    counselorSlots: buildInitialSlots(),
    counselingBookings: [],
    serviceProviders: SEED_PROVIDERS.map(p => ({ ...p })),
    serviceReviews: [],
    serviceBookings: [],
    aiConversations: {},
    auditLogs: [],
    otpCodes: {},
    loginLogs: [],
    deletedUsers: []
  };
}

function loadState() {
  const defaults = createDefaultState();
  if (!fs.existsSync(DB_FILE)) return defaults;

  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw);

    const state = {
      ...defaults,
      ...parsed,
      counters: { ...defaults.counters, ...(parsed.counters || {}) }
    };

    if (!Array.isArray(state.counselors) || state.counselors.length === 0) {
      state.counselors = SEED_COUNSELORS.map(c => ({ ...c }));
    }
    if (!Array.isArray(state.counselorSlots) || state.counselorSlots.length === 0) {
      state.counselorSlots = buildInitialSlots();
    }
    if (!Array.isArray(state.serviceProviders) || state.serviceProviders.length === 0) {
      state.serviceProviders = SEED_PROVIDERS.map(p => ({ ...p }));
    }
    if (!Array.isArray(state.loginLogs)) state.loginLogs = [];
    if (!Array.isArray(state.deletedUsers)) state.deletedUsers = [];

    // تحديث عداد ID الأعضاء لو فيه أعضاء مسجلين سابقاً
    const maxRegId = state.registeredUsers.reduce((m, u) => Math.max(m, Number(u.id) || 0), 100);
    if (state.counters.userId <= maxRegId) state.counters.userId = maxRegId + 1;

    return state;
  } catch (err) {
    console.error('Error reading DB file, starting with defaults:', err.message);
    return defaults;
  }
}

const state = loadState();

function saveDatabase() {
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

function nextId(counterKey) {
  if (!state.counters[counterKey]) state.counters[counterKey] = 1;
  const val = state.counters[counterKey];
  state.counters[counterKey] = val + 1;
  return val;
}

function getAllUsers() {
  const deletedSet = new Set((state.deletedUsers || []).map(Number));
  const combined = [...state.registeredUsers, ...initialUsers].filter(
    u => !deletedSet.has(Number(u.id))
  );
  return combined.map(u => {
    const ov = state.userOverrides[u.id] || {};
    const isDemo = !u.isRealUser;
    const defaultVerified = isDemo ? true : Boolean(u.verified);
    const verified = ov.verified !== undefined ? ov.verified : defaultVerified;
    const avatarRaw = ov.avatar !== undefined ? ov.avatar : u.avatar;

    return {
      ...u,
      email: u.email ? String(u.email).trim().toLowerCase() : '',
      phone: u.phone ? String(u.phone).trim() : '',
      emailVerified: ov.emailVerified !== undefined ? ov.emailVerified : Boolean(u.emailVerified || isDemo),
      verified,
      kycStatus: ov.kycStatus || u.kycStatus || (verified ? 'approved' : 'unverified'),
      isVip: ov.isVip !== undefined ? ov.isVip : Boolean(u.isVip),
      isBanned: ov.isBanned !== undefined ? ov.isBanned : Boolean(u.isBanned),
      profileViews: ov.profileViews !== undefined ? ov.profileViews : (u.profileViews || (12 + (Number(u.id) % 35))),
      education: u.education || 'جامعي',
      maritalStatus: u.maritalStatus || 'أعزب / عزباء',
      incomeTier: u.incomeTier || 'متوسط',
      preferences: u.preferences || { lifestyle: 'متوازن', ambition: 'متوسط', family: 'تقليدي' },
      quiz: u.quiz ? { ...getDefaultQuiz(u), ...u.quiz } : getDefaultQuiz(u),
      blockedUsers: Array.isArray(u.blockedUsers) ? u.blockedUsers : [],
      avatar: avatarRaw || null,
      avatarPrivacy: u.avatarPrivacy || 'matches_only',
      isDemo
    };
  });
}

function sanitizeUserForView(u) {
  if (!u) return null;
  const { passwordHash, ...safe } = u;
  return safe;
}

function isBlockedBetween(userA, userB) {
  if (!userA || !userB) return false;
  const aBlocks = userA.blockedUsers || [];
  const bBlocks = userB.blockedUsers || [];
  return aBlocks.includes(Number(userB.id)) || bBlocks.includes(Number(userA.id));
}

function getConversationKey(id1, id2) {
  const a = Number(id1);
  const b = Number(id2);
  return a < b ? `${a}_${b}` : `${b}_${a}`;
}

function getInboxCount(userId) {
  let count = 0;
  const uid = Number(userId);
  Object.keys(state.directMessages).forEach(key => {
    const parts = key.split('_').map(Number);
    if (parts.includes(uid)) {
      const msgs = state.directMessages[key] || [];
      if (msgs.length > 0 && Number(msgs[msgs.length - 1].senderId) !== uid) count++;
    }
  });
  return count;
}

function getTodayStartedChatsCount(user) {
  if (!user?.dailyChats) return 0;
  const today = new Date().toISOString().slice(0, 10);
  if (user.dailyChats.date !== today) return 0;
  return (user.dailyChats.targets || []).length;
}

function logAdminAction(action, targetType, targetId, details, ipAddress) {
  const entry = {
    id: nextId('auditId'),
    action,
    targetType,
    targetId: targetId != null ? String(targetId) : null,
    details: String(details || '').slice(0, 500),
    ipAddress: String(ipAddress || '').slice(0, 45),
    createdAt: new Date().toLocaleString('ar-EG'),
    isoDate: new Date().toISOString()
  };
  state.auditLogs.unshift(entry);
  if (state.auditLogs.length > 500) state.auditLogs.length = 500;
  saveDatabase();
  syncAuditToMySQL(entry);
  return entry;
}

function logUserLogin(user, ipAddress, eventType = 'login') {
  if (!user) return null;
  if (!Array.isArray(state.loginLogs)) state.loginLogs = [];
  const entry = {
    id: nextId('loginLogId'),
    userId: Number(user.id),
    memberCode: user.memberCode || '',
    userName: user.name || '',
    email: user.email || '',
    phone: user.phone || '',
    city: user.city || '',
    gender: user.gender || '',
    eventType,
    ipAddress: String(ipAddress || '').slice(0, 45),
    createdAt: new Date().toLocaleString('ar-EG'),
    isoDate: new Date().toISOString()
  };
  state.loginLogs.unshift(entry);
  if (state.loginLogs.length > 500) state.loginLogs.length = 500;
  saveDatabase();
  return entry;
}

async function deleteUserCompletely(userId) {
  const uid = Number(userId);
  if (!Number.isInteger(uid) || uid <= 0) return false;

  // استبعاد الحساب نهائياً من القراءة المستقبلية (بما في ذلك حسابات usersData التجريبية)
  if (!Array.isArray(state.deletedUsers)) state.deletedUsers = [];
  if (!state.deletedUsers.includes(uid)) state.deletedUsers.push(uid);

  // حذف الحساب من registeredUsers وجميع الإعدادات المرتبطة
  state.registeredUsers = (state.registeredUsers || []).filter(u => Number(u.id) !== uid);
  if (state.userOverrides) delete state.userOverrides[uid];
  if (state.guardians) delete state.guardians[uid];
  if (state.aiConversations) delete state.aiConversations[uid];
  if (state.otpCodes) delete state.otpCodes[uid];

  // حذف كل الطلبات والحجوزات والبلاغات والتقييمات الخاصة به
  state.kycRequests = (state.kycRequests || []).filter(k => Number(k.userId) !== uid);
  state.vipRequests = (state.vipRequests || []).filter(v => Number(v.userId) !== uid);
  state.userReports = (state.userReports || []).filter(
    r => Number(r.reporterId) !== uid && Number(r.targetId) !== uid
  );
  state.moderationFlags = (state.moderationFlags || []).filter(f => Number(f.senderId) !== uid);
  state.counselingBookings = (state.counselingBookings || []).filter(b => Number(b.userId) !== uid);
  state.serviceBookings = (state.serviceBookings || []).filter(b => Number(b.userId) !== uid);
  state.serviceReviews = (state.serviceReviews || []).filter(r => Number(r.userId) !== uid);

  // حذف محادثاته الخاصة
  if (state.directMessages) {
    Object.keys(state.directMessages).forEach(key => {
      const parts = key.split('_').map(Number);
      if (parts.includes(uid)) delete state.directMessages[key];
    });
  }

  // فك الحظر عنه من باقي المستخدمين
  (state.registeredUsers || []).forEach(u => {
    if (Array.isArray(u.blockedUsers)) {
      u.blockedUsers = u.blockedUsers.filter(id => Number(id) !== uid);
    }
  });

  saveDatabase();

  // حذف الحساب وجميع بياناته من MySQL إن كان متصلاً
  if (mysqlConnected && mysqlPool) {
    try {
      await mysqlPool.execute('DELETE FROM identity_verifications WHERE user_id = ?', [uid]);
      await mysqlPool.execute('DELETE FROM vip_requests WHERE user_id = ?', [uid]);
      await mysqlPool.execute('DELETE FROM reports WHERE reporter_id = ? OR reported_user_id = ?', [uid, uid]);
      await mysqlPool.execute('DELETE FROM users WHERE id = ?', [uid]);
    } catch (err) {
      console.warn('MySQL user delete skipped:', err.message);
    }
  }

  return true;
}

function recomputeProviderRating(providerId) {
  const pid = Number(providerId);
  const provider = state.serviceProviders.find(p => Number(p.id) === pid);
  if (!provider) return;
  const reviews = state.serviceReviews.filter(r => Number(r.providerId) === pid);
  if (reviews.length === 0) return;
  const avg = reviews.reduce((sum, r) => sum + (Number(r.rating) || 0), 0) / reviews.length;
  provider.ratingAvg = Number(avg.toFixed(2));
}

// =========================================================
// المزامنة الاختيارية الحقيقية مع MySQL (XAMPP أو Railway)
// =========================================================
let mysqlPool = null;
let mysqlConnected = false;
let mysqlLastError = null;

async function initMySQLIfConfigured() {
  const mysqlUrl = (process.env.MYSQL_URL || '').trim();
  const dbName = (process.env.DB_NAME || '').trim();
  const dbHost = (process.env.DB_HOST || '').trim();

  if (!mysqlUrl && !(dbName && dbHost)) {
    return false;
  }

  try {
    mysqlPool = mysqlUrl
      ? mysql.createPool(mysqlUrl)
      : mysql.createPool({
          host: dbHost,
          port: Number(process.env.DB_PORT) || 3306,
          user: process.env.DB_USER || 'root',
          password: process.env.DB_PASSWORD || '',
          database: dbName,
          waitForConnections: true,
          connectionLimit: 5,
          charset: 'utf8mb4'
        });

    await mysqlPool.query('SELECT 1');
    mysqlConnected = true;
    mysqlLastError = null;
    console.log('✅ MySQL connected — relational sync enabled.');

    // مزامنة أولية للأعضاء والكتالوج
    const users = getAllUsers();
    for (const u of users) await syncUserToMySQL(u);
    for (const c of state.counselors) await syncCounselorToMySQL(c);
    for (const p of state.serviceProviders) await syncProviderToMySQL(p);
    return true;
  } catch (err) {
    mysqlConnected = false;
    mysqlLastError = err.message;
    console.warn(`⚠️ MySQL unavailable (${err.message}) — running safely on JSON store.`);
    return false;
  }
}

function getDbStatus() {
  return {
    mode: mysqlConnected ? 'MySQL + Local Cache' : 'Local JSON Store (Atomic)',
    mysqlConnected,
    mysqlLastError
  };
}

function mapGenderSql(g) {
  return g === 'أنثى' ? 'female' : 'male';
}

function mapPrivacySql(p) {
  if (p === 'all' || p === 'public') return 'public';
  if (p === 'hidden') return 'hidden';
  if (p === 'vip_only') return 'vip_only';
  return 'matches_only';
}

function mapIncomeSql(inc) {
  if (inc === 'منخفض' || inc === 'low') return 'low';
  if (inc === 'فوق المتوسط' || inc === 'above_medium') return 'above_medium';
  if (inc === 'مرتفع' || inc === 'high') return 'high';
  return 'medium';
}

async function syncUserToMySQL(user) {
  if (!mysqlConnected || !mysqlPool || !user) return;
  try {
    const cityParts = String(user.city || 'القاهرة - مدينة نصر').split('-');
    const governorate = (cityParts[0] || 'القاهرة').trim().slice(0, 60);
    const city = (cityParts[1] || governorate).trim().slice(0, 80);
    const age = Number(user.age) || 25;
    const birthYear = new Date().getUTCFullYear() - age;
    const birthDate = /^\d{4}-\d{2}-\d{2}$/.test(user.birthDate || '') ? user.birthDate : `${birthYear}-01-01`;
    const email = user.email && user.email.includes('@') ? user.email.trim().toLowerCase() : `${user.memberCode.toLowerCase()}@seed.mawadda.local`;
    const phone = user.phone ? String(user.phone).trim() : `0000${String(user.id).padStart(7, '0')}`;

    await mysqlPool.execute(
      `INSERT INTO users
        (id, member_code, full_name, email, phone, password_hash, role, gender, birth_date, marital_status,
         governorate, city, education_level, job_title, monthly_income_tier, bio, avatar_path, avatar_visibility,
         is_email_verified, is_identity_verified, is_vip, is_banned)
       VALUES (?, ?, ?, ?, ?, ?, 'user', ?, ?, 'single', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         full_name=VALUES(full_name), email=VALUES(email), phone=VALUES(phone),
         password_hash=VALUES(password_hash), governorate=VALUES(governorate), city=VALUES(city),
         job_title=VALUES(job_title), bio=VALUES(bio), avatar_path=VALUES(avatar_path),
         avatar_visibility=VALUES(avatar_visibility), is_email_verified=VALUES(is_email_verified),
         is_identity_verified=VALUES(is_identity_verified), is_vip=VALUES(is_vip), is_banned=VALUES(is_banned)`,
      [
        Number(user.id),
        user.memberCode,
        String(user.name || '').slice(0, 120),
        email,
        phone,
        user.passwordHash || 'seed-account-locked',
        mapGenderSql(user.gender),
        birthDate,
        governorate,
        city,
        String(user.education || 'جامعي').slice(0, 100),
        String(user.job || '').slice(0, 120),
        mapIncomeSql(user.incomeTier),
        String(user.bio || '').slice(0, 1000),
        user.avatar || null,
        mapPrivacySql(user.avatarPrivacy),
        user.emailVerified ? 1 : 0,
        user.verified ? 1 : 0,
        user.isVip ? 1 : 0,
        user.isBanned ? 1 : 0
      ]
    );
  } catch (err) {
    console.warn('MySQL user sync skipped:', err.message);
  }
}

async function syncKycToMySQL(kyc) {
  if (!mysqlConnected || !mysqlPool || !kyc) return;
  try {
    await mysqlPool.execute(
      `INSERT INTO identity_verifications
        (user_id, national_id_hash, national_id_enc, national_id_last4, id_card_front_path, id_card_back_path,
         medical_cert_path, criminal_record_path, status, admin_notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         status=VALUES(status), admin_notes=VALUES(admin_notes),
         id_card_front_path=VALUES(id_card_front_path), id_card_back_path=VALUES(id_card_back_path),
         medical_cert_path=VALUES(medical_cert_path), criminal_record_path=VALUES(criminal_record_path)`,
      [
        Number(kyc.userId),
        kyc.nationalIdHash,
        JSON.stringify(kyc.nationalIdEnc),
        kyc.nationalIdLast4,
        kyc.idFrontFile,
        kyc.idBackFile,
        kyc.medicalFile || null,
        kyc.criminalFile || null,
        kyc.status || 'pending',
        kyc.adminNotes || null
      ]
    );
  } catch (err) {
    console.warn('MySQL KYC sync skipped:', err.message);
  }
}

async function syncCounselorToMySQL(c) {
  if (!mysqlConnected || !mysqlPool || !c) return;
  try {
    await mysqlPool.execute(
      `INSERT INTO counselors (id, full_name, center_name, specialty, governorate, bio, session_fee, meeting_platform, rating_avg, is_verified, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE full_name=VALUES(full_name), session_fee=VALUES(session_fee), is_active=VALUES(is_active)`,
      [c.id, c.fullName, c.centerName || null, c.specialty, c.governorate, c.bio || null, c.sessionFee || 0, c.meetingPlatform || 'jitsi', c.ratingAvg || 0, c.isVerified ? 1 : 0, c.isActive ? 1 : 0]
    );
  } catch (err) {
    console.warn('MySQL counselor sync skipped:', err.message);
  }
}

async function syncProviderToMySQL(p) {
  if (!mysqlConnected || !mysqlPool || !p) return;
  try {
    await mysqlPool.execute(
      `INSERT INTO service_providers
        (id, category, name, governorate, city, price_range_min, price_range_max, platform_discount_pct, license_number, phone, description, rating_avg, is_verified, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name=VALUES(name), price_range_min=VALUES(price_range_min), price_range_max=VALUES(price_range_max), rating_avg=VALUES(rating_avg), is_active=VALUES(is_active)`,
      [p.id, p.category, p.name, p.governorate, p.city, p.priceMin || 0, p.priceMax || 0, p.discountPct || 0, p.licenseNumber || null, p.phone, p.description || null, p.ratingAvg || 0, p.isVerified ? 1 : 0, p.isActive ? 1 : 0]
    );
  } catch (err) {
    console.warn('MySQL provider sync skipped:', err.message);
  }
}

async function syncDirectMessageToMySQL(userA, userB, msgObj) {
  if (!mysqlConnected || !mysqlPool || !msgObj) return;
  try {
    const u1 = Math.min(Number(userA), Number(userB));
    const u2 = Math.max(Number(userA), Number(userB));
    await mysqlPool.execute(
      `INSERT INTO conversations (user_one_id, user_two_id) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
      [u1, u2]
    );
    const [rows] = await mysqlPool.execute(
      `SELECT id FROM conversations WHERE user_one_id = ? AND user_two_id = ? LIMIT 1`,
      [u1, u2]
    );
    if (!rows || !rows[0]) return;
    const convId = rows[0].id;
    await mysqlPool.execute(
      `INSERT INTO direct_messages (conversation_id, sender_id, cipher_text, iv, auth_tag, is_flagged, flag_reason)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [convId, Number(msgObj.senderId), msgObj.encrypted.cipherText, msgObj.encrypted.iv, msgObj.encrypted.authTag, msgObj.isFlagged ? 1 : 0, msgObj.flagReason || null]
    );
  } catch (err) {
    console.warn('MySQL message sync skipped:', err.message);
  }
}

async function syncVipToMySQL(reqItem) {
  if (!mysqlConnected || !mysqlPool || !reqItem) return;
  try {
    await mysqlPool.execute(
      `INSERT INTO vip_requests (user_id, plan_name, amount, payment_method, receipt_path, ai_check_status, ai_check_notes, status)
       VALUES (?, 'VIP الذهبية', ?, 'vodafone_cash', ?, ?, ?, ?)`,
      [Number(reqItem.userId), Number(reqItem.amount) || 199, reqItem.receiptFile || 'deleted', reqItem.aiCheckStatus || 'not_checked', reqItem.aiNote || null, reqItem.status || 'pending']
    );
  } catch (err) {
    console.warn('MySQL VIP sync skipped:', err.message);
  }
}

async function syncReportToMySQL(rep) {
  if (!mysqlConnected || !mysqlPool || !rep) return;
  try {
    await mysqlPool.execute(
      `INSERT INTO reports (reporter_id, reported_user_id, reason, status)
       VALUES (?, ?, ?, ?)`,
      [Number(rep.reporterId), Number(rep.targetId), String(rep.reason || '').slice(0, 120), rep.status || 'open']
    );
  } catch (err) {
    console.warn('MySQL report sync skipped:', err.message);
  }
}

async function syncAuditToMySQL(entry) {
  if (!mysqlConnected || !mysqlPool || !entry) return;
  try {
    const [admins] = await mysqlPool.execute(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`);
    if (!admins || !admins[0]) return;
    await mysqlPool.execute(
      `INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, details, ip_address)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [admins[0].id, entry.action, entry.targetType, Number(entry.targetId) || null, entry.details, entry.ipAddress]
    );
  } catch (err) {
    console.warn('MySQL audit sync skipped:', err.message);
  }
}

module.exports = {
  DATA_DIR,
  DB_FILE,
  AVATARS_DIR,
  PRIVATE_DIR,
  PRIVATE_KYC_DIR,
  PRIVATE_RECEIPTS_DIR,
  state,
  saveDatabase,
  nextId,
  getAllUsers,
  sanitizeUserForView,
  isBlockedBetween,
  getConversationKey,
  getInboxCount,
  getTodayStartedChatsCount,
  logAdminAction,
  logUserLogin,
  deleteUserCompletely,
  recomputeProviderRating,
  initMySQLIfConfigured,
  getDbStatus,
  syncUserToMySQL,
  syncKycToMySQL,
  syncCounselorToMySQL,
  syncProviderToMySQL,
  syncDirectMessageToMySQL,
  syncVipToMySQL,
  syncReportToMySQL,
  syncAuditToMySQL
};