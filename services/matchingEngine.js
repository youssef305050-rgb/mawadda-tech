const QUIZ_CONFIG = [
  {
    key: 'religious',
    title: 'المحور الديني والأخلاقي',
    icon: '🕌',
    weight: 30,
    questions: [
      {
        name: 'religiousCommitment',
        label: 'درجة الالتزام الديني والأخلاقي',
        weight: 12,
        options: [
          { value: 'ملتزم_جدا', label: 'ملتزم جداً وأحافظ على الشعائر باستمرار', score: 4 },
          { value: 'ملتزم', label: 'ملتزم ومعتدل في تطبيق القيم الدينية', score: 3 },
          { value: 'متوسط', label: 'التزام متوسط وأسعى للأفضل', score: 2 },
          { value: 'مرن', label: 'أميل للمرونة الثقافية والشخصية', score: 1 }
        ]
      },
      {
        name: 'moralPriority',
        label: 'أولوية الاختيار في شريك الحياة',
        weight: 10,
        options: [
          { value: 'الدين_والخلق', label: 'الدين وحسن الخلق أولاً', score: 4 },
          { value: 'الصدق_والاحترام', label: 'الصدق والاحترام وتحمل المسؤولية', score: 3 },
          { value: 'التفاهم_النفسي', label: 'التفاهم النفسي والراحة العاطفية', score: 2 },
          { value: 'الاستقرار_المادي', label: 'الاستقرار المادي والمستوى الاجتماعي', score: 1 }
        ]
      },
      {
        name: 'familyValues',
        label: 'الطابع القيمي العام للأسرة',
        weight: 8,
        options: [
          { value: 'محافظ_اصيل', label: 'محافظ وأصيل يحترم العادات والتقاليد', score: 4 },
          { value: 'متوازن_قيميا', label: 'متوازن يجمع بين الأصالة والمرونة', score: 3 },
          { value: 'عصري_مرن', label: 'عصري ومرن مع احترام المبادئ الأساسية', score: 2 }
        ]
      }
    ]
  },
  {
    key: 'cultural',
    title: 'المحور الثقافي والتعليمي',
    icon: '📚',
    weight: 20,
    questions: [
      {
        name: 'educationLevel',
        label: 'المستوى التعليمي والثقافي',
        weight: 10,
        options: [
          { value: 'دراسات_عليا', label: 'دراسات عليا (ماجستير / دكتوراه)', score: 4 },
          { value: 'جامعي', label: 'مؤهل جامعي', score: 3 },
          { value: 'فوق_متوسط', label: 'مؤهل فوق متوسط / معهد', score: 2 },
          { value: 'متوسط', label: 'مؤهل متوسط', score: 1 }
        ]
      },
      {
        name: 'culturalInterests',
        label: 'طبيعة الاهتمامات وأسلوب الحياة الثقافي',
        weight: 10,
        options: [
          { value: 'علمي_ثقافي', label: 'القراءة والتطوير الذاتي والمعرفة', score: 4 },
          { value: 'عملي_ميداني', label: 'العمل الحر والتخطيط والإنجاز', score: 3 },
          { value: 'ابداعي_فني', label: 'الفنون والتصميم والذوق الهادئ', score: 2 },
          { value: 'بسيط_عائلي', label: 'الاجتماعيات الهادئة والاهتمام بالبيت', score: 1 }
        ]
      }
    ]
  },
  {
    key: 'financial',
    title: 'المحور المادي والاقتصادي',
    icon: '💰',
    weight: 25,
    questions: [
      {
        name: 'finance',
        label: 'الرؤية حول التخطيط المالي والإنفاق',
        weight: 10,
        options: [
          { value: 'الزوج_مسؤول', label: 'الزوج مسؤول بالكامل عن الإنفاق الأساسي', score: 4 },
          { value: 'تعاون_مرن', label: 'الإنفاق الأساسي على الزوج مع تعاون مرن', score: 3 },
          { value: 'مشاركة', label: 'ميزانية مشتركة وتعاون مالي كامل', score: 2 }
        ]
      },
      {
        name: 'housing',
        label: 'طبيعة السكن والاستقلال الأسري',
        weight: 8,
        options: [
          { value: 'شقة_مملوكة_مستقلة', label: 'سكن مستقل مملوك وجاهز', score: 4 },
          { value: 'مستقل_تماما', label: 'سكن مستقل قيد التجهيز أو حسب الاتفاق', score: 3 },
          { value: 'ايجار_مناسب', label: 'إيجار مناسب لتيسير الزواج', score: 2 },
          { value: 'قرب_الاهل', label: 'سكن مستقل بالقرب من الأهل أو بيت عائلة', score: 1 }
        ]
      },
      {
        name: 'mahrView',
        label: 'الموقف من تكاليف الزواج والمهر والتجهيز',
        weight: 7,
        options: [
          { value: 'تيسير_كامل', label: 'أولوية قصوى لتيسير التكاليف والبساطة', score: 4 },
          { value: 'متوسط_عادل', label: 'توازن عادل حسب القدرة الفعلية للطرفين', score: 3 },
          { value: 'حسب_العرف', label: 'الالتزام الكامل بالعرف السائد للعائلة', score: 2 }
        ]
      }
    ]
  },
  {
    key: 'social',
    title: 'المحور الاجتماعي والنفسي',
    icon: '🤝',
    weight: 25,
    questions: [
      {
        name: 'work',
        label: 'الموقف من عمل الزوجة بعد الزواج',
        weight: 7,
        options: [
          { value: 'داعم_للعمل', label: 'أدعم الاستمرار في العمل وتحقيق الطموح', score: 4 },
          { value: 'مرن_حسب_الظروف', label: 'مرن حسب ظروف الأسرة والأبناء', score: 3 },
          { value: 'تفرغ_للأسرة', label: 'أفضل التفرغ الكامل للبيت والأسرة', score: 2 }
        ]
      },
      {
        name: 'conflict',
        label: 'أسلوب إدارة الخلافات والحوار',
        weight: 7,
        options: [
          { value: 'حوار_هادئ', label: 'الهدوء أولاً ثم النقاش العقلاني', score: 4 },
          { value: 'حل_وسط_مرن', label: 'التفاهم وتقديم تنازلات متبادلة', score: 3 },
          { value: 'مصارحة_فورية', label: 'المصارحة الفورية وعدم تأجيل المشكلة', score: 2 }
        ]
      },
      {
        name: 'familyRole',
        label: 'توزيع المسؤوليات داخل المنزل',
        weight: 6,
        options: [
          { value: 'تشاركي_حديث', label: 'تشاركي مرن يتعاون فيه الطرفان', score: 4 },
          { value: 'متوازن_الادوار', label: 'تقسيم متوازن مع مساعدة وقت الحاجة', score: 3 },
          { value: 'تقليدي_واضح', label: 'تقسيم واضح للأدوار حسب التقاليد', score: 2 }
        ]
      },
      {
        name: 'future',
        label: 'وتيرة التخطيط للمستقبل والأهداف',
        weight: 5,
        options: [
          { value: 'تخطيط_تدريجي', label: 'تخطيط طويل المدى وبناء تدريجي مستقر', score: 4 },
          { value: 'متوسط_المدى', label: 'خطط مرنة تُحدّث حسب الظروف', score: 3 },
          { value: 'استقرار_سريع', label: 'التركيز على الاستقرار العاجل وتكوين الأسرة', score: 2 }
        ]
      }
    ]
  }
];

// فهرس سريع لتحويل قيمة أي اختيار إلى درجة رقمية لحساب التوافق الجزئي
const SCORE_MAP = {};
const LABEL_MAP = {};
QUIZ_CONFIG.forEach(pillar => {
  pillar.questions.forEach(q => {
    SCORE_MAP[q.name] = {};
    LABEL_MAP[q.name] = {};
    q.options.forEach(opt => {
      SCORE_MAP[q.name][opt.value] = opt.score;
      LABEL_MAP[q.name][opt.value] = opt.label;
    });
  });
});

function inferEducationFromJob(job) {
  const j = String(job || '');
  if (/معيد|دكتور|استشار|باحث/.test(j)) return 'دراسات_عليا';
  if (/مهندس|طبيب|صيدل|محاسب|محام|مبرمج|مطور|مصمم|محلل|معلم|مدرس|مدير|صحفي|مترجم|مرشد/.test(j)) return 'جامعي';
  return 'جامعي';
}

function getDefaultQuiz(user) {
  const id = Number(user?.id) || 1;
  const lifestyle = user?.preferences?.lifestyle || 'متوازن';
  const ambition = user?.preferences?.ambition || 'متوسط';
  const family = user?.preferences?.family || 'تقليدي';

  return {
    religiousCommitment: family === 'تقليدي' ? (id % 3 === 0 ? 'ملتزم_جدا' : 'ملتزم') : (id % 2 === 0 ? 'ملتزم' : 'متوسط'),
    moralPriority: family === 'تقليدي' ? 'الدين_والخلق' : (id % 2 === 0 ? 'الصدق_والاحترام' : 'التفاهم_النفسي'),
    familyValues: family === 'تقليدي' ? 'محافظ_اصيل' : (id % 2 === 0 ? 'متوازن_قيميا' : 'عصري_مرن'),
    educationLevel: inferEducationFromJob(user?.job),
    culturalInterests: ambition === 'عالي' ? (id % 2 === 0 ? 'علمي_ثقافي' : 'عملي_ميداني') : (id % 2 === 0 ? 'بسيط_عائلي' : 'ابداعي_فني'),
    finance: family === 'تقليدي' ? (id % 2 === 0 ? 'الزوج_مسؤول' : 'تعاون_مرن') : 'مشاركة',
    housing: id % 4 === 0 ? 'شقة_مملوكة_مستقلة' : (id % 3 === 0 ? 'ايجار_مناسب' : (id % 2 === 0 ? 'مستقل_تماما' : 'قرب_الاهل')),
    mahrView: id % 3 === 0 ? 'تيسير_كامل' : (id % 2 === 0 ? 'متوسط_عادل' : 'حسب_العرف'),
    work: ambition === 'عالي' ? 'داعم_للعمل' : (family === 'تقليدي' && id % 3 === 0 ? 'تفرغ_للأسرة' : 'مرن_حسب_الظروف'),
    conflict: lifestyle === 'هادئ' ? 'حوار_هادئ' : (lifestyle === 'متوازن' ? 'حل_وسط_مرن' : 'مصارحة_فورية'),
    familyRole: family === 'تقليدي' ? 'تقليدي_واضح' : (id % 2 === 0 ? 'تشاركي_حديث' : 'متوازن_الادوار'),
    future: ambition === 'عالي' ? 'تخطيط_تدريجي' : (id % 2 === 0 ? 'متوسط_المدى' : 'استقرار_سريع')
  };
}

function normalizeQuizPayload(rawBody, fallbackUser) {
  const base = getDefaultQuiz(fallbackUser || {});
  const out = {};
  QUIZ_CONFIG.forEach(pillar => {
    pillar.questions.forEach(q => {
      const val = String(rawBody?.[q.name] || '').trim();
      out[q.name] = SCORE_MAP[q.name][val] !== undefined ? val : base[q.name];
    });
  });
  return out;
}

function similarityRatio(valA, valB, fieldName) {
  const map = SCORE_MAP[fieldName] || {};
  const a = map[valA];
  const b = map[valB];
  if (a === undefined || b === undefined) return 0.5;
  const diff = Math.abs(a - b);
  if (diff === 0) return 1.0;
  if (diff === 1) return 0.65;
  if (diff === 2) return 0.35;
  return 0.15;
}

function calculateSmartMatch(targetUser, viewer) {
  if (!viewer) {
    return {
      score: 75,
      summary: 'أكمل اختبار التوافق الذكي للحصول على نسبة دقيقة عبر المحاور الأربعة.',
      reasons: [],
      breakdown: {
        religious: { label: 'الديني والأخلاقي', icon: '🕌', score: 22.5, max: 30, pct: 75 },
        cultural: { label: 'الثقافي والتعليمي', icon: '📚', score: 15, max: 20, pct: 75 },
        financial: { label: 'المادي والاقتصادي', icon: '💰', score: 18.8, max: 25, pct: 75 },
        social: { label: 'الاجتماعي والنفسي', icon: '🤝', score: 18.8, max: 25, pct: 75 }
      }
    };
  }

  const qViewer = { ...getDefaultQuiz(viewer), ...(viewer.quiz || {}) };
  const qTarget = { ...getDefaultQuiz(targetUser), ...(targetUser.quiz || {}) };

  let totalScore = 0;
  const breakdown = {};
  const strongPillars = [];
  const exactMatches = [];

  QUIZ_CONFIG.forEach(pillar => {
    let pillarEarned = 0;
    pillar.questions.forEach(q => {
      const ratio = similarityRatio(qViewer[q.name], qTarget[q.name], q.name);
      pillarEarned += q.weight * ratio;
      if (ratio === 1.0) exactMatches.push(q.label);
    });
    const pct = Math.round((pillarEarned / pillar.weight) * 100);
    breakdown[pillar.key] = {
      label: pillar.title.replace('المحور ', ''),
      icon: pillar.icon,
      score: Number(pillarEarned.toFixed(1)),
      max: pillar.weight,
      pct
    };
    totalScore += pillarEarned;
    if (pct >= 80) strongPillars.push(breakdown[pillar.key].label);
  });

  // عامل تقارب العمر الخفيف لتحسين الواقعية (+3 / -4 بحد أقصى)
  const ageDiff = Math.abs((Number(targetUser.age) || 26) - (Number(viewer.age) || 26));
  if (ageDiff <= 4) totalScore += 2;
  else if (ageDiff >= 12) totalScore -= 3;

  const finalScore = Math.max(25, Math.min(99, Math.round(totalScore)));
  const summary =
    strongPillars.length > 0
      ? `توافق ${finalScore}% — أبرز نقاط الاتفاق: ${strongPillars.slice(0, 2).join(' و')}.`
      : `توافق ${finalScore}% — ينصح بالحوار المتأني لمناقشة التوقعات المشتركة.`;

  return {
    score: finalScore,
    summary,
    reasons: exactMatches.slice(0, 5),
    breakdown
  };
}

module.exports = {
  QUIZ_CONFIG,
  getDefaultQuiz,
  normalizeQuizPayload,
  calculateSmartMatch
};