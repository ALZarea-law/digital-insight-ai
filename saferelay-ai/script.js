const year = document.getElementById('year');
if (year) year.textContent = new Date().getFullYear();

const form = document.getElementById('messageForm');
const resultBox = document.getElementById('resultBox');
const messageText = document.getElementById('messageText');
const messageType = document.getElementById('messageType');

// English terms match whole words ("skills" is not "kill"). Arabic terms match inside words,
// because prefixes and suffixes attach to the stem. All patterns run on normalizeMessage() output.
const blockedTerms = [
  ['قتل', /قتل/], ['تهديد', /تهديد/], ['ابتزاز', /ابتزاز/], ['فضيحة', /فضيح|افضح/],
  ['كراهية', /كراهية/], ['لعنة', /لعنة/], ['حقير', /حقير/], ['كلب', /كلب/], ['حيوان', /حيوان/],
  ['kill', /\bkill(s|ed|er|ing)?\b/], ['threat', /\bthreat(s|en|ens|ened|ening)?\b/],
  ['blackmail', /\bblackmail(s|ed|er|ing)?\b/], ['hate', /\bhat(e|es|ed|eful|ing)\b/],
  ['expose', /\bexpos(e|es|ed|ing)\b/], ['stupid', /\bstupid(ity|ly)?\b/], ['idiot', /\bidiot(s|ic)?\b/],
];

// Wording that can be a threat or an apology, so a person decides.
const possibleThreat = /[اين]ؤذي|ساذيك|[ات]ضربك|ستندم|سوف تندم|[ان]نشر صور/;

// Could be a call for help: never auto-reject it, or nobody would read it.
const selfHarm = /انتحر|انتحار|\bsuicid(e|al)\b/;

const riskyPatterns = [
  /(?<!\d)(?:(?:\+|00)?966[\s-]?|0)5\d(?:[\s-]?\d){7}(?!\d)/,
  /\b\d{10,}\b/,
  /@\w{3,}/,
  /https?:\/\//
];

function normalizeMessage(text) {
  return text.trim().toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/[٠-٩]/g, (digit) => digit.charCodeAt(0) - 0x0660)
    .replace(/[۰-۹]/g, (digit) => digit.charCodeAt(0) - 0x06F0);
}

function analyzeMessage(text) {
  const clean = normalizeMessage(text);
  const hits = blockedTerms.filter(([, pattern]) => pattern.test(clean)).map(([label]) => label);
  const hasRiskyData = riskyPatterns.some(pattern => pattern.test(clean));
  const length = clean.length;

  if (!length) {
    return { level: 'warn', title: 'الرسالة فارغة', body: 'اكتب رسالة أولاً حتى يتم تحليلها.' };
  }

  if (length < 12) {
    return { level: 'warn', title: 'الرسالة قصيرة جداً', body: 'اكتب رسالة أوضح حتى لا تبدو مزعجة أو غير مفهومة.' };
  }

  if (selfHarm.test(clean)) {
    return { level: 'warn', noRewrite: true, title: 'تحتاج مراجعة عاجلة', body: 'قد تتعلق الرسالة بخطر على حياة شخص، لذلك لا تُرفض آلياً. إذا كنت في خطر الآن فاتصل بالطوارئ أو تحدث مع شخص تثق به.' };
  }

  if (hits.length) {
    return { level: 'danger', title: 'مرفوضة مبدئياً', body: `تم رصد كلمات أو نبرة عالية الخطورة: ${hits.join('، ')}. يجب إعادة الصياغة قبل الإرسال.` };
  }

  if (possibleThreat.test(clean)) {
    return { level: 'warn', noRewrite: true, title: 'تحتاج مراجعة', body: 'قد تُفهم بعض العبارات على أنها تهديد. أعد صياغتها إن لم تقصد ذلك.' };
  }

  if (hasRiskyData) {
    return { level: 'warn', title: 'تحتاج مراجعة', body: 'تم رصد رقم، رابط، أو معرف حساب. في النسخة الحقيقية يجب مراجعتها لتجنب التشهير أو الإزعاج.' };
  }

  return { level: 'ok', title: 'قابلة للإرسال مبدئياً', body: 'الرسالة تبدو خالية من المخاطر الواضحة. في النسخة النهائية ستمر عبر فلترة AI وBackend آمن قبل الإرسال.' };
}

function suggestRewrite(text, type) {
  const base = text.trim();
  if (!base) return '';
  const prefixes = {
    'اعتذار': 'أرغب في إيصال اعتذار محترم دون إحراج: ',
    'نصيحة': 'هذه ملاحظة بنية طيبة وأتمنى أن تُفهم باحترام: ',
    'ملاحظة عمل': 'ملاحظة مهنية أود إيصالها بهدوء: ',
    'شكوى': 'أرغب في تقديم ملاحظة تحتاج معالجة، بصيغة محترمة: ',
    'إعجاب محترم': 'رسالة تقدير محترمة دون أي ضغط أو إزعاج: ',
    'تنبيه': 'تنبيه مهم أرسله بنية الإصلاح وليس الإساءة: '
  };
  return `${prefixes[type] || ''}${base}`;
}

if (form) {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = messageText.value;
    const type = messageType.value;
    const analysis = analyzeMessage(text);
    const rewrite = suggestRewrite(text, type);

    resultBox.className = `result show ${analysis.level}`;
    // Keep every result as text nodes: user messages must never enter an HTML parser.
    const title = document.createElement('strong');
    title.textContent = analysis.title;
    const summary = document.createElement('p');
    summary.textContent = analysis.body;
    const nodes = [title, summary];
    const note = document.createElement('p');
    if (analysis.noRewrite) {
      // Wrapping a threat or a call for help in polite wording would only disguise it.
    } else if (analysis.level !== 'danger') {
      const separator = document.createElement('hr');
      const label = document.createElement('strong');
      label.textContent = 'صياغة مقترحة:';
      note.append(label, document.createElement('br'), document.createTextNode(rewrite));
      nodes.push(separator, note);
    } else {
      note.textContent = 'الاقتراح المهني: أعد كتابة الرسالة بنبرة هادئة ومحددة.';
      nodes.push(note);
    }
    resultBox.replaceChildren(...nodes);
  });
}
