const express = require('express');
const bodyParser = require('body-parser');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static('public'));
app.set('view engine', 'ejs');

// بيانات الأعضاء (مع تفضيلات التوافق)
const users = [
  {
    id: 1,
    name: 'سارة عبد الرحمن',
    age: 24,
    gender: 'أنثى',
    city: 'العاشر من رمضان',
    bio: 'صيدلانية، أقدّر الاستقرار الأسري والهدوء وأبحث عن شريك حياة طموح.',
    preferences: { lifestyle: 'هادئ', ambition: 'عالي', family: 'تقليدي' }
  },
  {
    id: 2,
    name: 'أحمد محمود',
    age: 27,
    gender: 'ذكر',
    city: 'القاهرة',
    bio: 'مهندس برمجيات، أحب العمل والتطوير المستمر وأبحث عن شريكة متفهمة.',
    preferences: { lifestyle: 'متوازن', ambition: 'عالي', family: 'مرن' }
  }
];

// تخزين المحادثات لكل عضو حسب الـ ID
const chats = {
  1: [{ sender: 'سارة عبد الرحمن', text: 'أهلاً بك في منصة مودة، يسعدني التعرف الجاد.' }],
  2: [{ sender: 'أحمد محمود', text: 'السلام عليكم، أهلاً بك!' }]
};

// تفضيلات المستخدم الحالي (يتم تحديثها عند تسجيل حساب جديد)
let currentUser = {
  name: 'أنت (زائر)',
  preferences: { lifestyle: 'هادئ', ambition: 'عالي', family: 'تقليدي' }
};

// دالة حساب نسبة التوافق الذكي
function calculateCompatibility(userPrefs) {
  let score = 40; // نسبة أساسية
  if (userPrefs.lifestyle === currentUser.preferences.lifestyle) score += 20;
  if (userPrefs.ambition === currentUser.preferences.ambition) score += 20;
  if (userPrefs.family === currentUser.preferences.family) score += 20;
  return score;
}

// الصفحة الرئيسية
app.get('/', (req, res) => {
  const usersWithMatch = users.map(u => ({
    ...u,
    matchScore: calculateCompatibility(u.preferences)
  }));
  res.render('index', { users: usersWithMatch, currentUser });
});

// صفحة التسجيل
app.get('/register', (req, res) => {
  res.render('register');
});

// استقبال بيانات التسجيل وتحديث تفضيلاتك لحساب التوافق
app.post('/register', (req, res) => {
  const newPrefs = {
    lifestyle: req.body.lifestyle,
    ambition: req.body.ambition,
    family: req.body.family
  };

  const newUser = {
    id: users.length + 1,
    name: req.body.name,
    age: req.body.age,
    gender: req.body.gender,
    city: req.body.city,
    bio: req.body.bio,
    preferences: newPrefs
  };

  users.push(newUser);
  chats[newUser.id] = [{ sender: newUser.name, text: 'مرحباً! تم إنشاء ملفي الشخصي للتو.' }];
  currentUser = { name: req.body.name, preferences: newPrefs };
  res.redirect('/');
});

// صفحة الشات مع عضو محدد
app.get('/chat/:id', (req, res) => {
  const targetUser = users.find(u => u.id == req.params.id);
  if (!targetUser) return res.redirect('/');
  const messages = chats[targetUser.id] || [];
  res.render('chat', { targetUser, messages, currentUser });
});

// إرسال رسالة في الشات مع رد تفاعلي تلقائي للتجربة
app.post('/chat/:id', (req, res) => {
  const id = req.params.id;
  const targetUser = users.find(u => u.id == id);
  if (targetUser && req.body.message.trim() !== '') {
    if (!chats[id]) chats[id] = [];
    chats[id].push({ sender: currentUser.name, text: req.body.message });

    // رد تلقائي ذكي لمحاكاة التفاعل الحي
    const replies = [
      'أهلاً بك! نقطة رائعة، يسعدني نوضح توقعاتنا أكثر.',
      'متفق معك جداً، الجدية والوضوح أهم شيء من البداية.',
      'تشرفنا جداً، هل تفضل أن يكون التواصل القادم بمشاركة ولي الأمر؟'
    ];
    const randomReply = replies[Math.floor(Math.random() * replies.length)];
    chats[id].push({ sender: targetUser.name, text: randomReply });
  }
  res.redirect(`/chat/${id}`);
});

app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});