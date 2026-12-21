function normalizeArabic(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/(.)\1{2,}/g, '$1$1')
    .replace(/\s+/g, ' ')
    .trim();
}

const MODERATION_RULES = [
  {
    code: 'financial_scam',
    label: 'محاولة طلب تحويل مالي أو بيانات حساسة',
    severity: 'high',
    patterns: [
      'فودافون كاش',
      'اتصالات كاش',
      'اورنج كاش',
      'انستاباي',
      'instapay',
      'حولي فلوس',
      'ابعتلي فلوس',
      'محتاج فلوس',
      'سلفني',
      'تحويل بنكي',
      'رقم الحساب',
      'رمز التفعيل',
      'كلمه السر',
      'الباسورد',
      'otp'
    ]
  },
  {
    code: 'harassment_abuse',
    label: 'ألفاظ مسيئة أو مضايقة',
    severity: 'high',
    patterns: [
      'نصاب',
      'نصابين',
      'غبي',
      'حمار',
      'وسخ',
      'قذر',
      'سافل',
      'متخلف',
      'كلب',
      'تهديد',
      'هفضحك',
      'هبتزك',
      'ابتزاز',
      'scam',
      'idiot'
    ]
  },
  {
    code: 'external_contact',
    label: 'مشاركة وسيلة تواصل خارج المنصة',
    severity: 'medium',
    patterns: [
      'واتساب',
      'واتس اب',
      'على الواتس',
      'عالواتس',
      'تليجرام',
      'تيليجرام',
      'انستجرام',
      'فيسبوك',
      'whatsapp',
      'telegram',
      'snapchat',
      'facebook',
      'كلمني بره',
      'خارج المنصه'
    ]
  },
  {
    code: 'non_serious',
    label: 'مؤشر عدم جدية في الزواج',
    severity: 'low',
    patterns: [
      'تسليه بس',
      'تعارف عابر',
      'علاقه عابره',
      'بلاش جواز',
      'مش جاد',
      'مش ناوي جواز',
      'صور خاصه',
      'ابعتيلي صورتك'
    ]
  }
];

const SEVERITY_RANK = { low: 1, medium: 2, high: 3 };

function inspectMessage(rawText) {
  const original = String(rawText || '');
  const normalized = normalizeArabic(original);
  const rules = [];
  const reasons = [];
  let highestSeverity = null;

  function addFlag(code, label, severity) {
    if (!rules.includes(code)) {
      rules.push(code);
      reasons.push(label);
    }
    if (!highestSeverity || SEVERITY_RANK[severity] > SEVERITY_RANK[highestSeverity]) {
      highestSeverity = severity;
    }
  }

  for (const rule of MODERATION_RULES) {
    const hit = rule.patterns.some(p => normalized.includes(normalizeArabic(p)));
    if (hit) addFlag(rule.code, rule.label, rule.severity);
  }

  // كشف أرقام الموبايل المصرية حتى لو مفصولة بمسافات أو شرطات
  if (/(?:\+?20[\s\-]?)?01[0125](?:[\s\-]?\d){8}/.test(original)) {
    addFlag('phone_leak', 'مشاركة رقم هاتف داخل المحادثة', 'medium');
  }

  // كشف الروابط الخارجية
  if (/(https?:\/\/|www\.|wa\.me|t\.me|bit\.ly)/i.test(original)) {
    addFlag('external_link', 'إرسال رابط خارجي غير مصرح به', 'medium');
  }

  return {
    flagged: rules.length > 0,
    highestSeverity: highestSeverity || 'low',
    rules,
    reasons,
    summary: reasons.join(' • ')
  };
}

module.exports = { inspectMessage, normalizeArabic };