// Demo triage dashboard. Statuses match public.messages.status in supabase/schema.sql.
// `reason` is what analyzeMessage() in script.js finds; the regression test keeps them in step.
const demoMessages = [
  { id: 1, type: 'شكوى', minutesAgo: 1560, status: 'needs_review', reason: 'تحتوي على رقم جوال', body: 'الطلب تأخر أكثر من المتوقع، أرجو التواصل معي على 0500000000.' },
  { id: 2, type: 'نصيحة', minutesAgo: 190, status: 'needs_review', reason: 'تحتوي على رابط', body: 'هذا المقال قد يفيدكم في تنظيم الاجتماعات: https://example.org/meetings' },
  { id: 3, type: 'تنبيه', minutesAgo: 35, status: 'needs_review', reason: 'تحتوي على معرّف حساب', body: 'الحساب @example_account ينشر صوراً من داخل المكتب.' },
  { id: 4, type: 'ملاحظة عمل', minutesAgo: 80, status: 'approved', reason: '', body: 'أقترح تحسين طريقة توزيع المهام داخل الفريق.' },
  { id: 5, type: 'اعتذار', minutesAgo: 400, status: 'approved', reason: '', body: 'أعتذر عن حدّة كلامي في اجتماع أمس، لم أقصد التقليل من جهدك.' },
  { id: 6, type: 'نصيحة', minutesAgo: 2900, status: 'approved', reason: '', body: 'لو أُرسل جدول الأعمال قبل الاجتماع بيوم لكان النقاش أسرع.' },
  { id: 7, type: 'تنبيه', minutesAgo: 610, status: 'rejected', reason: 'كلمة عالية الخطورة: فضيحة', body: 'إن لم ترد اليوم فستكون فضيحة أمام الجميع.' },
  { id: 8, type: 'ملاحظة عمل', minutesAgo: 1500, status: 'rejected', reason: 'كلمة عالية الخطورة: حيوان', body: 'أقترح أن يزور الفريق ملجأ الحيوانات في يوم التطوع.' },
];

const statusTitles = {
  needs_review: 'بانتظار قرارك',
  approved: 'مقبولة',
  rejected: 'مرفوضة',
  archived: 'مؤرشفة',
};

const statusHints = {
  needs_review: 'الأقدم أولاً. اقبل الرسالة لتبقى في صندوقك، أو ارفضها.',
  approved: 'الفحص الآلي قد يخطئ. إذا وجدت رسالة مسيئة هنا فارفضها.',
  rejected: 'النص مخفي حتى تختار إظهاره. إذا رُفضت رسالة بالخطأ فاقبلها.',
  archived: 'رسائل انتهيت منها.',
};

const emptyTexts = {
  needs_review: 'لا توجد رسائل تنتظر قرارك.',
  approved: 'لا توجد رسائل مقبولة.',
  rejected: 'لا توجد رسائل مرفوضة.',
  archived: 'لم تؤرشف أي رسالة بعد.',
};

const actions = {
  approve: { label: 'قبول', to: 'approved', done: 'قُبلت الرسالة.' },
  reject: { label: 'رفض', to: 'rejected', done: 'رُفضت الرسالة.' },
  archive: { label: 'أرشفة', to: 'archived', done: 'أُرشفت الرسالة.' },
  unarchive: { label: 'إلغاء الأرشفة', to: 'approved', done: 'أُعيدت الرسالة إلى المقبولة.' },
};

const actionsByStatus = {
  needs_review: ['approve', 'reject'],
  approved: ['archive', 'reject'],
  rejected: ['approve'],
  archived: ['unarchive'],
};

function countByStatus(messages) {
  const counts = { needs_review: 0, approved: 0, rejected: 0, archived: 0 };
  messages.forEach((message) => { counts[message.status] += 1; });
  return counts;
}

function messagesFor(messages, status) {
  const direction = status === 'needs_review' ? -1 : 1;
  return messages
    .filter((message) => message.status === status)
    .sort((a, b) => direction * (a.minutesAgo - b.minutesAgo));
}

function applyAction(messages, id, actionName) {
  return messages.map((message) => {
    if (message.id !== id || !actionsByStatus[message.status].includes(actionName)) return message;
    return { ...message, status: actions[actionName].to, decided: true };
  });
}

function verdictText(message) {
  if (message.status === 'needs_review') return `أوقفها الفحص الآلي: ${message.reason}`;
  if (message.status === 'archived') return 'مؤرشفة';
  if (message.decided) return message.status === 'approved' ? 'قبلتها أنت' : 'رفضتها أنت';
  return message.status === 'approved' ? 'اجتازت الفحص الآلي' : `رفضها الفحص الآلي: ${message.reason}`;
}

function relativeTime(minutesAgo) {
  const format = new Intl.RelativeTimeFormat('ar-u-nu-latn', { numeric: 'auto' });
  if (minutesAgo < 60) return format.format(-minutesAgo, 'minute');
  if (minutesAgo < 1440) return format.format(-Math.round(minutesAgo / 60), 'hour');
  return format.format(-Math.round(minutesAgo / 1440), 'day');
}

const dashList = document.getElementById('dashList');

if (dashList) {
  const heading = document.getElementById('dashHeading');
  const hint = document.getElementById('dashHint');
  const status = document.getElementById('dashStatus');
  const notice = document.getElementById('dashNotice');
  const noticeText = document.getElementById('dashNoticeText');
  const tiles = [...document.querySelectorAll('[data-filter]')];

  let messages = demoMessages;
  let filter = 'needs_review';
  let undo = null;

  const button = (label, className, onClick) => {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = className;
    node.textContent = label;
    node.addEventListener('click', onClick);
    return node;
  };

  // Message bodies come from anonymous senders: text nodes only, never an HTML parser.
  const renderCard = (message) => {
    const card = document.createElement('article');
    card.className = `card dash-card ${message.status}`;
    card.tabIndex = -1;
    card.dataset.id = message.id;

    const top = document.createElement('div');
    top.className = 'dash-top';
    const type = document.createElement('h3');
    type.id = `dash-type-${message.id}`;
    type.textContent = message.type;
    card.setAttribute('aria-labelledby', type.id);
    const time = document.createElement('span');
    time.textContent = relativeTime(message.minutesAgo);
    top.append(type, time);

    const verdict = document.createElement('p');
    verdict.className = 'dash-verdict';
    verdict.textContent = verdictText(message);

    const body = document.createElement('p');
    body.className = 'dash-body';
    body.dir = 'auto';
    body.id = `dash-body-${message.id}`;
    body.textContent = message.body;

    const row = document.createElement('div');
    row.className = 'dash-actions';
    actionsByStatus[message.status].forEach((name) => {
      const node = button(actions[name].label, `btn ${name === 'approve' && message.status === 'needs_review' ? 'primary' : 'ghost'}`, (event) => {
        // The next card slides under the pointer, so the second click of a double-click must not decide it.
        if (event.detail < 2) act(message.id, name);
      });
      node.setAttribute('aria-describedby', body.id);
      row.append(node);
    });

    if (message.status === 'rejected') {
      body.hidden = true;
      const toggle = button('إظهار النص', 'btn ghost', () => {
        body.hidden = !body.hidden;
        toggle.textContent = body.hidden ? 'إظهار النص' : 'إخفاء النص';
        toggle.setAttribute('aria-expanded', String(!body.hidden));
      });
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-controls', body.id);
      // A description would read the hidden text aloud, so point at the reason instead.
      verdict.id = `dash-verdict-${message.id}`;
      [...row.children].forEach((node) => node.setAttribute('aria-describedby', verdict.id));
      row.prepend(toggle);
    }

    card.append(top, verdict, body, row);
    return card;
  };

  const render = () => {
    const counts = countByStatus(messages);
    tiles.forEach((tile) => {
      tile.setAttribute('aria-pressed', String(tile.dataset.filter === filter));
      tile.classList.toggle('is-empty', counts[tile.dataset.filter] === 0);
      tile.querySelector('[data-count]').textContent = counts[tile.dataset.filter];
    });
    heading.textContent = statusTitles[filter];
    const visible = messagesFor(messages, filter);
    hint.textContent = visible.length ? statusHints[filter] : '';
    if (visible.length) {
      dashList.replaceChildren(...visible.map(renderCard));
    } else {
      const empty = document.createElement('p');
      empty.className = 'dash-empty';
      empty.textContent = emptyTexts[filter];
      dashList.replaceChildren(empty);
    }
    notice.hidden = !undo;
  };

  const focusCard = (id) => {
    const card = id && dashList.querySelector(`[data-id="${id}"]`);
    (card || heading).focus();
  };

  const act = (id, name) => {
    const visible = messagesFor(messages, filter);
    const index = visible.findIndex((message) => message.id === id);
    // Focus lands on the next card, not its button, so a repeated Enter cannot decide it.
    const next = visible[index + 1] || visible[index - 1];
    undo = { messages, filter, id };
    messages = applyAction(messages, id, name);
    noticeText.textContent = actions[name].done;
    status.textContent = `${actions[name].done} يمكنك التراجع.`;
    render();
    focusCard(next && next.id);
  };

  document.getElementById('dashUndo').addEventListener('click', () => {
    const { id } = undo;
    ({ messages, filter } = undo);
    undo = null;
    status.textContent = 'تم التراجع عن آخر قرار.';
    render();
    focusCard(id);
  });

  tiles.forEach((tile) => tile.addEventListener('click', () => {
    filter = tile.dataset.filter;
    render();
  }));

  render();
}
