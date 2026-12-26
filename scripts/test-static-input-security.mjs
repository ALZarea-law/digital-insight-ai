import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');

function element(tag) {
  return {
    tag, children: [], dataset: {}, textContent: '', className: '',
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = [...children]; },
  };
}

test('finder catalog uses text nodes and rejects unsafe affiliate schemes', () => {
  const source = read('../start.html');
  const start = source.indexOf('    const addCampaignParams = (url, tool) => {');
  const end = source.indexOf('    const boot = async () => {', start);
  assert.ok(start > -1 && end > start, 'finder implementation is present');
  const recommendations = element('div');
  const document = {
    getElementById: (id) => id === 'recommendations' ? recommendations : null,
    createElement: element,
    createDocumentFragment: () => element('#fragment'),
    createTextNode: (text) => ({tag: '#text', textContent: text}),
  };
  const context = vm.createContext({ URL, document });
  vm.runInContext(source.slice(start, end) + '\nglobalThis.secureFinder = { addCampaignParams, renderTools };', context);
  const { addCampaignParams, renderTools } = context.secureFinder;
  for (const value of ['javascript:alert(1)', 'data:text/html,hello', 'http://example.org/', 'not a URL']) {
    assert.equal(addCampaignParams(value, 'Tool'), null, 'unsafe URLs cannot become clickable links');
  }
  assert.match(addCampaignParams('https://example.org/a', 'Tool Name'), /^https:\/\/example\.org\/a\?/);
  const payload = '<img src=x onerror=alert(1)>';
  renderTools([{name: payload, label: payload, category: 'video', bestFor: payload,
    strength: payload, caution: payload, url: 'javascript:alert(1)'}], 'video');
  const article = recommendations.children[0].children[0];
  assert.equal(article.children[1].textContent, payload);
  assert.equal(article.children.some((node) => node.tag === 'a'), false);
  assert.equal(source.slice(start, end).includes('innerHTML'), false, 'no HTML parsing sink in tool renderer');

  renderTools([{name: 'Safe Tool', label: 'Safe', category: 'video', bestFor: 'Test',
    strength: 'Test', caution: 'Test', url: 'https://example.org/'}], 'video');
  const safeArticle = recommendations.children[0].children[0];
  const link = safeArticle.children.find((node) => node.tag === 'a');
  assert.ok(link && link.href.startsWith('https://example.org/'));
  assert.equal(link.rel, 'sponsored nofollow noopener noreferrer');
});

test('SafeRelay PII checks remain stable across repeated messages', () => {
  const source = read('../saferelay-ai/script.js');
  const elements = new Map();
  let submit;
  elements.set('messageForm', { addEventListener(type, listener) { if (type === 'submit') submit = listener; } });
  elements.set('messageText', { value: '' });
  elements.set('messageType', { value: 'نصيحة' });
  const resultBox = element('div');
  elements.set('resultBox', resultBox);
  const context = vm.createContext({
    document: {
      getElementById: (id) => elements.get(id) || null,
      createElement: element,
      createTextNode: (value) => ({tag: '#text', textContent: value}),
    },
    Date,
  });
  vm.runInContext(source + '\nglobalThis.safeRelayTests = { analyzeMessage };', context);
  const { analyzeMessage } = context.safeRelayTests;
  for (const message of [
    'الرقم للتواصل 0501234567 وشكراً',
    'هذه وصلة https://example.org للمراجعة',
    'هذا المعرف @exampleaccount للمراجعة',
  ]) {
    for (let i = 0; i < 12; i++) {
      assert.equal(analyzeMessage(message).level, 'warn', 'PII/links must be consistently flagged');
    }
  }
  assert.equal(analyzeMessage('هذا نص طبيعي للمراجعة بدون معلومات شخصية').level, 'ok');
  const payload = '<svg onload=alert(1)> عبارة اختبار إضافية';
  elements.get('messageText').value = payload;
  submit({ preventDefault() {} });
  assert.ok(resultBox.children.length > 0);
  const suggestion = resultBox.children.find((node) => node.tag === 'p' && node.children.length > 0);
  assert.ok(suggestion);
  assert.equal(suggestion.children[2].textContent.includes(payload), true, 'raw message stays a text node');
  elements.get('messageText').value = 'سوف أؤذيك إذا لم تدفع المبلغ';
  submit({ preventDefault() {} });
  assert.deepEqual(resultBox.children.map((node) => node.tag), ['strong', 'p'], 'a possible threat gets no polite rewrite');
  assert.equal(source.includes('innerHTML'), false, 'result must not parse arbitrary HTML');
});

function loadDashboard() {
  const context = vm.createContext({ document: { getElementById: () => null }, Date, Intl });
  vm.runInContext(read('../saferelay-ai/script.js') + '\n' + read('../saferelay-ai/dashboard.js')
    + '\nglobalThis.dash = { analyzeMessage, demoMessages, countByStatus, messagesFor, applyAction, verdictText };', context);
  return context.dash;
}

test('SafeRelay dashboard samples agree with the real message filter', () => {
  const { analyzeMessage, demoMessages, countByStatus } = loadDashboard();
  const statusFor = { ok: 'approved', warn: 'needs_review', danger: 'rejected' };
  for (const message of demoMessages) {
    const result = analyzeMessage(message.body);
    assert.equal(message.status, statusFor[result.level], message.body);
    if (result.level === 'danger') {
      assert.ok(result.body.includes(message.reason.split(': ')[1]), 'shown reason is the matched term');
    }
  }
  const counts = countByStatus(demoMessages);
  assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), demoMessages.length);
});

test('SafeRelay dashboard decisions move one message and leave the source intact', () => {
  const { demoMessages, messagesFor, applyAction, verdictText } = loadDashboard();
  const queue = messagesFor(demoMessages, 'needs_review');
  assert.ok(queue[0].minutesAgo > queue[1].minutesAgo, 'oldest waiting message comes first');
  const id = queue[0].id;
  const after = applyAction(demoMessages, id, 'reject');
  assert.equal(after.find((m) => m.id === id).status, 'rejected');
  assert.equal(verdictText(after.find((m) => m.id === id)), 'رفضتها أنت');
  assert.equal(demoMessages.find((m) => m.id === id).status, 'needs_review', 'undo relies on the old list');
  assert.equal(after.filter((m, i) => m !== demoMessages[i]).length, 1);
  assert.equal(applyAction(demoMessages, id, 'archive').find((m) => m.id === id).status, 'needs_review',
    'an undecided message cannot be archived');
});

test('SafeRelay dashboard renders message bodies without an HTML parser', () => {
  assert.doesNotMatch(read('../saferelay-ai/dashboard.js'), /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
});

test('SafeRelay filter separates ordinary words, contact details and possible threats', () => {
  const { analyzeMessage } = loadDashboard();
  const cases = {
    ok: ['We need more skills training for the team', 'Whatever you decide is fine with me', 'موعدنا يوم 2026-12-26 10:30 في المكتب',
      'I appreciate the chateau photos you shared'],
    danger: ['I will kill you tomorrow', 'He keeps threatening everyone here', 'سأقتلك إن تكلمت مع أحد', 'سأفضحك أمام الجميع غداً',
      'سـأقـتـلك إن تكلمت مع أحد', 'سَأَقْتُلُكَ إن تكلمت', 'فضيحتك ستصل إلى الجميع'],
    warn: ['رقمي ٠٥٠١٢٣٤٥٦٧ للتواصل معي', 'اتصل بي على +966 50 123 4567 مساءً', 'رقمي ۰۵۰۱۲۳۴۵۶۷ للتواصل',
      'سوف أؤذيك إذا لم تدفع المبلغ', 'لم أقصد أن أؤذيك وأعتذر منك', 'ادفع المبلغ وإلا سأنشر صورك', 'أفكر في الانتحار ولا أعرف مع من أتكلم',
      'أريد أن أنتحر ولا أحد يسمعني', 'I have been feeling suicidal lately'],
  };
  for (const [level, messages] of Object.entries(cases)) {
    for (const message of messages) assert.equal(analyzeMessage(message).level, level, message);
  }
});
