'use strict';

const PLANS = [
  { day: 1, main: '阅读摸底，启动背词', course: '课程 0:00–2:00', video: 120, book: '真题册 · A 卷', exercise: '两篇仔细阅读，给错题找原文依据', timer: 20 },
  { day: 2, main: '长篇匹配与翻译', course: '课程 2:00–4:00', video: 120, book: '真题册 · A 卷', exercise: '一组长篇匹配，再做一段限时翻译', timer: 30 },
  { day: 3, main: '完成一套计时真题', course: '课程 4:00–5:00', video: 60, book: '真题册 · B 卷', exercise: '整卷模拟，作文 30、听力时段 25、阅读 40、翻译 30 分钟。听力可作答，也可按全选 D 模拟。', timer: 125 },
  { day: 4, main: '订正整卷，补一个弱项', course: '课程 5:00–7:00', video: 120, book: '真题册 · B 卷＋专项书', exercise: '订正上一天的整卷，补一组最薄弱的阅读专项，重写作文或翻译里最卡的部分', timer: 40 },
  { day: 5, main: '限时写一篇作文', course: '课程 7:00–9:00', video: 120, book: '真题册 · A 卷', exercise: '写一篇 30 分钟作文，用熟悉的模板完成开头、论证和收尾', timer: 30 },
  { day: 6, main: '完成首轮，练翻译', course: '课程 9:00–10:00', video: 60, book: '真题册', exercise: '另做一段真题翻译，再重做整卷订正时标出的阅读错题', timer: 30 },
  { day: 7, main: '全范围检测和错题复测', course: '回看课程笔记和错点', video: 20, book: '真题册 · B 卷＋专项书', exercise: '复测最容易丢分的题型，整理考前要翻的题号和错因', timer: 25 },
];

const KINDS = { word: '重合词汇', term: '翻译热词', template: '写作模板', quote: '写作金句' };
const MARKS = { good: '记得', unsure: '模糊', wrong: '忘了' };
const MODE_NAMES = { new: '学习新卡', review: '到期复习', quiz: '今日检测', card: '卡片练习' };
const CARDS = Array.isArray(window.STUDY_CARDS) ? window.STUDY_CARDS : [];
const BY_ID = new Map(CARDS.map(card => [card.id, card]));
const groupPractice = typeof createGroupPractice === 'function' ? createGroupPractice(CARDS, window.GROUP_ANSWERS) : null;
const STORAGE = 'cet4-sprint-2026-dec-v1';
const BACKUP_FORMAT = 'cet4-study-progress';
const MS_DAY = 86400000;
const ORIGINAL_DATES = { startDate: '2026-12-03', examDate: '2026-12-12' };
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const PAGE_SIZE = 20;
const APP = document.querySelector('#app');
const DIALOG = document.querySelector('#study');
const NOTICE = document.querySelector('#notice');
const TODAY_FORMAT = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
});
const TIME_FORMAT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function dateNumber(iso) {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return NaN;
  const value = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(value) && new Date(value).toISOString().slice(0, 10) === iso ? value / MS_DAY : NaN;
}

function shiftDate(iso, offset) {
  return new Date((dateNumber(iso) + offset) * MS_DAY).toISOString().slice(0, 10);
}

function shortDate(iso) {
  const [, month, date] = iso.split('-').map(Number);
  return `${month} 月 ${date} 日`;
}

function proposedDates() {
  const today = TODAY_FORMAT.format(new Date());
  const startDate = today > ORIGINAL_DATES.startDate ? today : ORIGINAL_DATES.startDate;
  const examDate = startDate < ORIGINAL_DATES.examDate ? ORIGINAL_DATES.examDate : shiftDate(startDate, 9);
  return { startDate, examDate };
}

function validDates(value) {
  const start = dateNumber(value?.startDate);
  const exam = dateNumber(value?.examDate);
  return Number.isFinite(start) && Number.isFinite(exam) && exam >= start;
}

function dayDate(number) {
  return shiftDate(state.settings?.startDate || ORIGINAL_DATES.startDate, number - 1);
}

function dayName(number) {
  return WEEKDAYS[new Date(dateNumber(dayDate(number)) * MS_DAY).getUTCDay()];
}

function currentDay(now = new Date()) {
  return dateNumber(TODAY_FORMAT.format(now)) - dateNumber(dayDate(1)) + 1;
}

function safeLoad() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE) || '{}');
    const cards = data.cards || {};
    const days = data.days || {};
    const existing = Object.keys(cards).length || Object.keys(days).length;
    const settings = validDates(data.settings) ? data.settings : existing ? { ...ORIGINAL_DATES } : null;
    return { cards, days, settings, groupProgress: groupPractice?.cleanRecord(data.groupProgress, validISODate) || {} };
  } catch {
    return { cards: {}, days: {}, settings: null, groupProgress: {} };
  }
}

function validISODate(value) {
  return Number.isFinite(dateNumber(value));
}

let state = safeLoad();
let day = Math.min(7, Math.max(1, currentDay()));
let pageName = 'today';
let libraryKind = 'word';
let query = '';
let libraryPage = 1;
let session = null;
let noticeTimer;
let offlineReady = location.protocol === 'file:';
const deliveredReminders = new Set();

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
const plan = () => PLANS[day - 1];
const record = date => state.days[date] ||= {};
const getRecord = date => state.days[date] || {};
const formatMinutes = minutes => minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60} 小时` : `${minutes} 分钟`;
const low = value => String(value || '').normalize('NFKC').trim().toLowerCase();

function toast(message) {
  NOTICE.textContent = message;
  NOTICE.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { NOTICE.hidden = true; }, 9000);
}

function save() {
  try {
    localStorage.setItem(STORAGE, JSON.stringify(state));
  } catch {
    toast('当前浏览器无法保存进度，本次记录仅在此页面生效。');
  }
}

function dayFor(card) {
  const size = { word: 86, term: 20, template: 3, quote: 4 }[card.kind];
  return Math.min(card.kind === 'word' ? 6 : 7, Math.ceil(card.number / size));
}

function newCards(date = day) {
  return CARDS.filter(card => dayFor(card) === date && !state.cards[card.id]);
}

function dueCards(date = day) {
  const priority = { wrong: 0, unsure: 1, good: 2 };
  return CARDS.filter(card => {
    const entry = state.cards[card.id];
    return entry && entry.lastDay < date && entry.due <= date;
  }).sort((a, b) => priority[state.cards[a.id].grade] - priority[state.cards[b.id].grade] ||
    state.cards[a.id].due - state.cards[b.id].due);
}

function weakCards() {
  return CARDS.filter(card => ['unsure', 'wrong'].includes(state.cards[card.id]?.grade));
}

function counts(date) {
  const all = CARDS.filter(card => dayFor(card) === date).length;
  return { all, learned: all - newCards(date).length };
}

function quizResult(date) {
  const quiz = getRecord(date).quiz;
  return { completed: quiz?.index || 0, total: quiz?.ids.length || 0, good: quiz?.good || 0,
    done: Boolean(quiz?.ids.length && quiz.index === quiz.ids.length) };
}

function defaultTime(date, type) {
  if (type === 'course') return date === 3 || date === 4 ? '15:00' : '19:00';
  return date === 3 ? '09:00' : date === 4 ? '10:00' : '20:45';
}

function reminderTime(date, type) {
  return getRecord(date)[`${type}Time`] ?? defaultTime(date, type);
}

function checkReminders(now = new Date()) {
  if (!state.settings) return;
  const date = currentDay(now);
  if (date < 1 || date > 7 || document.visibilityState === 'hidden') return;
  const current = TIME_FORMAT.format(now);
  const due = ['course', 'exercise'].filter(type => {
    const time = reminderTime(date, type);
    const key = `${date}:${type}:${time}`;
    if (!time || current < time || getRecord(date)[`${type}Done`] || deliveredReminders.has(key)) return false;
    deliveredReminders.add(key);
    return true;
  });
  if (due.length) {
    const pending = PLANS[date - 1];
    const tasks = { course: pending.course, exercise: `${pending.book} · ${pending.exercise}` };
    toast(due.map(type => tasks[type]).join('　|　'));
  }
}

function pendingBeforeToday() {
  const actual = currentDay();
  return PLANS.filter(item => item.day < actual).flatMap(item => {
    const values = getRecord(item.day);
    const tasks = [];
    if (!values.courseDone) tasks.push('视频课程');
    if (!values.exerciseDone) tasks.push('做题练习');
    return tasks.length ? [{ day: item.day, tasks }] : [];
  });
}

function courseFields() {
  const saved = getRecord(day);
  const previous = PLANS.slice(0, day - 1).reverse().map(item => getRecord(item.day).checkpoint).find(Boolean);
  return `<article class="panel" id="course-task">
    <div class="panel-head">${panelTitle('视频课程', '▷')}${statusTag(saved.courseDone)}</div>
    <p>${plan().course} · ${formatMinutes(plan().video)}</p>
    ${previous ? `<p class="meta">上次进度 ${esc(previous)}</p>` : ''}
    <div class="reminder">
      ${timeField('course')}
      <label class="form-label">课程进度<input type="text" maxlength="160" data-field="checkpoint" placeholder="例如 第 3 节 18:25" value="${esc(saved.checkpoint)}"></label>
      <label class="check"><input type="checkbox" data-field="skipListening" ${saved.skipListening ? 'checked' : ''}>记录本段已跳过听力章节</label>
    </div>
    <button class="btn" data-action="done" data-type="course">${saved.courseDone ? '改为待完成' : '标记今日课程完成'}</button>
  </article>`;
}

function timeField(type) {
  return `<label class="form-label">提醒时间<input type="time" data-field="${type}Time" value="${esc(reminderTime(day, type))}"></label>`;
}

function statusTag(done) {
  return `<span class="tag ${done ? 'success' : 'pending'}">${done ? '已完成' : day < currentDay() ? '待补' : '待完成'}</span>`;
}

function exerciseFields() {
  const saved = getRecord(day);
  const timer = saved.timer;
  return `<article class="panel" id="exercise-task">
    <div class="panel-head">${panelTitle('做题练习', '☷')}${statusTag(saved.exerciseDone)}</div>
    <p><strong>${plan().book}</strong></p><p>${plan().exercise}</p>
    <div class="timer">
      <output data-timer aria-label="做题计时">${timeText(timerLeft())}</output>
      <button class="btn" data-action="timer">${timer?.until ? '暂停' : timer?.left === 0 ? '重新计时' : timer ? '继续' : '开始计时'}</button>
      <button class="btn" data-action="reset-timer">重置</button>
    </div>
    <div class="reminder">
      ${timeField('exercise')}
      <label class="form-label">题号与错因<textarea maxlength="2500" data-field="exerciseNote" placeholder="例如 2025 年 12 月第 1 套 47 题，定位偏了">${esc(saved.exerciseNote)}</textarea></label>
    </div>
    <button class="btn" data-action="done" data-type="exercise">${saved.exerciseDone ? '改为待完成' : '标记今日练习完成'}</button>
  </article>`;
}

function timerLeft() {
  const value = getRecord(day).timer;
  if (!value) return plan().timer * 60000;
  return value.until ? Math.max(0, value.until - Date.now()) : value.left;
}

function timeText(ms) {
  const seconds = Math.ceil(ms / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function tick() {
  const node = APP.querySelector('[data-timer]');
  if (!node) return;
  const remaining = timerLeft();
  node.value = timeText(remaining);
  const timer = getRecord(day).timer;
  if (timer?.until && remaining === 0) {
    record(day).timer = { left: 0 };
    save();
    APP.querySelector('[data-action="timer"]').textContent = '重新计时';
    toast('做题计时结束。可以记录错因和完成情况。');
  }
}

function heading(title, caption, right = '') {
  return `<header class="page-head"><div><h1>${title}</h1><p>${caption}</p></div>${right}</header>`;
}

function panelTitle(title, icon) {
  return `<h2 class="panel-title"><span class="icon-chip" aria-hidden="true">${icon}</span>${title}</h2>`;
}

function dayTabs() {
  return `<div class="days" aria-label="选择学习日">${PLANS.map(item => {
    const [, month, date] = dayDate(item.day).split('-').map(Number);
    return `<button class="day-tab" data-action="day" data-day="${item.day}" aria-label="第 ${item.day} 天，${shortDate(dayDate(item.day))} ${dayName(item.day)}" aria-pressed="${item.day === day}"><strong>${month}/${date}</strong><span>${dayName(item.day)}</span></button>`;
  }).join('')}</div>`;
}

function todayPage() {
  const next = plan();
  const available = newCards();
  const due = dueCards();
  const count = counts(day);
  const quiz = quizResult(day);
  const saved = getRecord(day);
  const examDate = state.settings.examDate;
  const gap = dateNumber(examDate) - dateNumber(TODAY_FORMAT.format(new Date()));
  const countdown = gap > 0 ? `距考试 ${gap} 天` : gap === 0 ? '今天考试' : '考试日已过';
  const shortWindow = dateNumber(examDate) <= dateNumber(dayDate(7));
  const start = due.length ? ['review', '开始复习'] : available.length ? ['new', '开始今天的背诵'] : ['quiz', quiz.done ? '再测一次' : '开始检测'];
  const prior = pendingBeforeToday();
  const dailyKinds = Object.entries(KINDS).map(([kind, label]) => {
    const chosen = CARDS.filter(card => card.kind === kind && dayFor(card) === day);
    if (!chosen.length) return '';
    const newCount = available.filter(card => card.kind === kind).length;
    const detail = kind === 'word' ? `${String(chosen[0].number).padStart(3,'0')}–${String(chosen.at(-1).number).padStart(3,'0')} · ${chosen.length} 词` :
      kind === 'template' ? `${chosen[0].group} · ${chosen.length} 句` : `${chosen.length} ${kind === 'term' ? '条' : '句'}`;
    const action = kind === 'quote' ? `<button class="btn" data-action="start" data-mode="new" data-kind="${kind}" ${newCount ? '' : 'disabled'}>${newCount ? '学卡片' : '学完'}</button>` :
      `<a class="btn" href="${groupLink(kind)}">${kind === 'word' ? '分组背词' : '按日学习'}</a>`;
    return `<div class="section-row"><div><h3>${label}</h3><p>${detail} · 已学 ${chosen.length - newCount}</p></div>${action}</div>`;
  }).join('');
  return `${heading('今日计划', `${shortDate(dayDate(1))}至${shortDate(dayDate(7))} · 背诵、视频课程与真题练习`, `<span class="countdown">${countdown}</span>`)}
    ${shortWindow ? '<p class="note-card">你的考试日在第 7 天或更早。可按实际空闲时间提前学习后续任务。</p>' : ''}
    ${dayTabs()}
    <section class="hero"><div><span class="eyebrow">第 ${day} 天 · ${shortDate(dayDate(day))} ${dayName(day)}</span><h2>${next.main}</h2>
      <p>${due.length ? `有 ${due.length} 张到期卡片，先复习再开始新内容。` : day === 7 ? '把一周学过的内容拉通测一遍，集中补错。' : '按计划学习，用今日检测找出明天要复习的内容。'}</p></div>
      <div class="hero-actions"><button class="btn primary" data-action="start" data-mode="${start[0]}">${start[1]}</button>
      <a class="btn" href="${groupLink('word')}">分组学习</a></div>
    </section>
    <div class="board"><div class="stack">
      <section class="panel"><div class="panel-head">${panelTitle('到期复习', '↺')}<span class="tag">${due.length} 张</span></div>
        <p>${due.length ? '建议用 15–20 分钟，先复习没记牢的卡片。每张独立保存，随时可继续。' : '当前没有已到期的卡片。'}</p>
        <div class="btn-group"><button class="btn" data-action="start" data-mode="review" ${due.length ? '' : 'disabled'}>复习到期卡片</button><a class="btn" href="#review">查看复习队列</a><a class="btn" href="#groups/word/review">复习昨天的词</a></div>
      </section>
      <section class="panel"><div class="panel-head">${panelTitle('新内容', 'Aa')}<span class="tag">${count.learned} / ${count.all} 张</span></div>
        ${dailyKinds || '<p>今天做全范围抽测和错题复测。</p>'}</section>
      <section class="panel"><div class="panel-head">${panelTitle('今日检测', '✓')}<span class="tag ${quiz.done ? 'success' : 'pending'}">${quiz.done ? '已完成' : '待完成'}</span></div>
        <p>${day === 7 ? '全范围抽测 60 个词、20 条翻译热词、6 类写作模板。' : '混合抽测 18 个词、5 条翻译热词、1 个写作句型。'}</p>
        <p>${quiz.total ? `已答 ${quiz.completed} / ${quiz.total} · 记得 ${quiz.good}` : '先作答，再对照答案自评。'}</p>
        <div class="btn-group"><button class="btn primary" data-action="start" data-mode="quiz">${quiz.done ? '再测一次' : quiz.completed ? '继续检测' : '开始检测'}</button></div>
      </section>
      ${shortWindow ? '' : `<section class="panel"><h2>考前两天</h2><p>${shortDate(shiftDate(examDate, -2))}补漏，${shortDate(shiftDate(examDate, -1))}轻复习错词、错题和已经背熟的句型。</p></section>`}
    </div><div class="stack">
      ${courseFields()}${exerciseFields()}
      <section class="panel"><h2>今日完成情况</h2>
        <ul class="data-list"><li><span>新卡片</span><strong>${count.learned} / ${count.all}</strong></li><li><span>检测记得</span><strong>${quiz.good} / ${quiz.completed}</strong></li><li><span>课程</span><strong>${saved.courseDone ? '已完成' : '待完成'}</strong></li><li><span>练习</span><strong>${saved.exerciseDone ? '已完成' : '待完成'}</strong></li></ul>
        ${prior.length ? `<div class="record-detail"><h3>前几天待补</h3>${prior.map(item => `<div class="section-row"><div><strong>${shortDate(dayDate(item.day))}</strong><p>${item.tasks.join('、')}</p></div><button class="btn" data-action="day" data-day="${item.day}">查看</button></div>`).join('')}</div>` : ''}
        <p class="meta">页面打开时按北京时间提醒。清空时间可关闭该条提醒。</p>
      </section>
    </div></div>`;
}

function renderLibraryList() {
  const container = APP.querySelector('#library-results');
  const filter = low(query);
  const found = CARDS.filter(card => card.kind === libraryKind &&
    (!filter || low(`${card.prompt} ${card.answer} ${card.group || ''} ${card.note || ''}`).includes(filter)));
  const pages = Math.max(1, Math.ceil(found.length / PAGE_SIZE));
  libraryPage = Math.min(libraryPage, pages);
  const visible = found.slice((libraryPage - 1) * PAGE_SIZE, libraryPage * PAGE_SIZE);
  container.innerHTML = `<p class="meta" aria-live="polite">${found.length} 张卡片</p>${visible.length ? `<div class="entries">${visible.map(card => `<article class="entry"><div><div class="headword">${esc(card.prompt)}</div>${card.group ? `<div class="helper">${esc(card.group)}</div>` : ''}</div><div><div>${esc(card.answer)}</div>${card.note ? `<div class="helper">${esc(card.note)}</div>` : ''}</div><button class="btn" data-action="start" data-mode="card" data-card="${card.id}">练习</button></article>`).join('')}</div>` : '<p>没有找到匹配的卡片。</p>'}
    <div class="pager"><button class="btn" data-action="library-page" data-shift="-1" ${libraryPage === 1 ? 'disabled' : ''}>上一页</button><span class="meta">第 ${libraryPage} / ${pages} 页</span><button class="btn" data-action="library-page" data-shift="1" ${libraryPage === pages ? 'disabled' : ''}>下一页</button></div>`;
}

function libraryView() {
  const kinds = Object.keys(KINDS);
  return `${heading('卡片库', '从 19 页速记 PDF 整理的 655 张学习卡片。', `<a class="btn" href="${groupLink(libraryKind === 'quote' ? 'word' : libraryKind)}">分组学习</a>`)}
    <div class="summary-grid">${kinds.map(kind => `<div class="panel"><strong>${CARDS.filter(card => card.kind === kind).length}</strong><p>${KINDS[kind]}</p></div>`).join('')}</div>
    <section class="panel"><div class="tabs" aria-label="卡片分类">${kinds.map(kind => `<button class="btn" data-action="library-kind" data-kind="${kind}" aria-pressed="${libraryKind === kind}">${KINDS[kind]}</button>`).join('')}</div>
      <div class="search-row"><input class="field" id="library-search" type="search" aria-label="搜索中英文" placeholder="搜索英文或中文" maxlength="150" value="${esc(query)}"><button class="btn" data-action="clear-search">清空</button></div>
      <div id="library-results"></div>
    </section>`;
}

function reviewView() {
  const due = dueCards();
  const weak = weakCards();
  const quiz = quizResult(day);
  return `${heading('复习与检测', '当天检测、次日回看错卡、隔三天再回忆。')}${dayTabs()}
    <div class="stack"><section class="panel"><div class="panel-head">${panelTitle(`第 ${day} 天到期复习`, '↺')}<span class="tag">${due.length} 张</span></div>
      <ul class="data-list">${Object.entries(KINDS).map(([kind, label]) => `<li><span>${label}</span><strong>${due.filter(card => card.kind === kind).length}</strong></li>`).join('')}</ul>
      <div class="btn-group"><button class="btn primary" data-action="start" data-mode="review" ${due.length ? '' : 'disabled'}>复习到期卡片</button></div>
    </section><section class="panel"><div class="panel-head">${panelTitle(`第 ${day} 天检测`, '✓')}<span class="tag">${quiz.completed} / ${quiz.total || (day === 7 ? 86 : 24)} 张</span></div>
      <p>${day === 7 ? '全范围抽测，优先抽反复答错的卡片。' : '会抽当天的新内容和以前学过的卡片，先作答再翻答案。'}</p>
      <div class="btn-group"><button class="btn primary" data-action="start" data-mode="quiz">${quiz.done ? '再测一次' : '开始或继续检测'}</button></div>
    </section><section class="panel"><div class="panel-head"><h2>易错卡片</h2><span class="tag pending">${weak.length} 张</span></div>
      ${weak.length ? `<div class="btn-group"><button class="btn" data-action="start" data-mode="review" data-kind="weak">练易错卡片</button></div><div class="entries">${weak.slice(0, 12).map(card => `<article class="entry"><strong>${esc(card.prompt)}</strong><span class="muted">${esc(card.answer)}</span><button class="btn" data-action="start" data-mode="card" data-card="${card.id}">练习</button></article>`).join('')}</div>${weak.length > 12 ? '<p class="meta">点击「练易错卡片」可继续练习列表中的全部卡片。</p>' : ''}` : '<p>标记为「模糊」或「忘了」的卡片会出现在这里。</p>'}
    </section></div>`;
}

function recordsView() {
  const seen = Object.values(state.cards);
  const videoCompleted = PLANS.filter(item => getRecord(item.day).courseDone).length;
  const exerciseCompleted = PLANS.filter(item => getRecord(item.day).exerciseDone).length;
  return `${heading('学习记录', '课程、练习和卡片进度保存在当前浏览器。')}
    <div class="summary-grid">${[[seen.length,'已学卡片'],[seen.filter(item => item.grade === 'good').length,'能回忆的卡片'],[videoCompleted + ' / 7','课程任务完成'],[exerciseCompleted + ' / 7','练习任务完成']].map(([count, label]) => `<div class="panel"><strong>${count}</strong><p>${label}</p></div>`).join('')}</div>
    <div class="records">${PLANS.map(item => {
      const data = getRecord(item.day);
      const counted = counts(item.day);
      const quiz = quizResult(item.day);
      return `<article class="panel"><div class="panel-head"><h2>${shortDate(dayDate(item.day))} · ${dayName(item.day)}</h2><button class="btn" data-action="view-date" data-day="${item.day}">查看计划</button></div>
        <ul class="data-list"><li><span>新卡片</span><strong>${counted.learned} / ${counted.all}</strong></li><li><span>检测记得 / 已答</span><strong>${quiz.good} / ${quiz.completed}</strong></li><li><span>课程</span><strong>${data.courseDone ? '已完成' : '待完成'}</strong></li><li><span>练习</span><strong>${data.exerciseDone ? '已完成' : '待完成'}</strong></li></ul>
        ${data.checkpoint || data.exerciseNote || data.skipListening ? `<div class="record-detail">${data.checkpoint ? `<p><strong>课程进度</strong> ${esc(data.checkpoint)}</p>` : ''}${data.skipListening ? '<p>已跳过本段听力</p>' : ''}${data.exerciseNote ? `<p><strong>练习笔记</strong> ${esc(data.exerciseNote)}</p>` : ''}</div>` : ''}</article>`;
    }).join('')}</div>`;
}

function settingsView() {
  const firstVisit = !state.settings;
  const dates = state.settings || proposedDates();
  const offlineText = location.protocol === 'file:' ? '你打开的是离线文件，卡片和学习功能已在文件中。' :
    offlineReady ? '已缓存学习站，可用同一浏览器离线打开。' : '首次联网打开时会缓存学习站，也可以下载独立离线文件。';
  return `${heading(firstVisit ? '开始你的四级计划' : '学习设置', firstVisit ? '选好日期就能开始，学习记录保存在这个浏览器。' : '调整日期，备份个人进度或下载离线文件。')}
    <form class="panel setup-card" id="schedule-form">${panelTitle('学习日期', '▦')}
      <div class="date-fields">
        <label class="form-label">开学日<input type="date" name="startDate" value="${esc(dates.startDate)}" required></label>
        <label class="form-label">考试日<input type="date" name="examDate" value="${esc(dates.examDate)}" required></label>
      </div>
      ${firstVisit ? '' : '<p class="meta">调整日期后，已有进度继续对应原来的学习日序号。</p>'}
      <p class="form-feedback" role="alert" id="date-feedback" hidden></p>
      <button type="submit" class="btn primary">${firstVisit ? '开始学习' : '保存日期'}</button>
    </form>
    <div class="stack settings-stack"><section class="panel"><h2>个人进度</h2><p>进度保存在当前浏览器。换设备或浏览器时，先导出，再在新设备导入。</p><div class="btn-group">
      ${firstVisit ? '' : '<button class="btn" data-action="export-progress">导出进度</button>'}
      <label class="form-label">导入进度文件<input type="file" id="import-progress" accept=".json,application/json" aria-describedby="import-feedback"></label>
      <p id="import-feedback" class="meta" role="status" hidden>正在读取进度文件…</p>
    </div></section>
    <section class="panel"><h2>离线使用</h2><p id="offline-status">${offlineText}</p>
      ${location.protocol === 'file:' ? '' : '<div class="btn-group"><a class="btn" href="offline.html" download="四级冲刺学习站-离线版.html">下载离线版</a></div>'}
    </section></div>`;
}

function render() {
  APP.setAttribute('aria-busy', 'false');
  if (!CARDS.length) {
    APP.innerHTML = `${heading('学习卡片载入失败', '可重新加载页面，或使用已下载的离线版。')}<button class="btn primary" data-action="reload">重新加载</button>`;
    return;
  }
  const active = document.activeElement;
  const action = APP.contains(active) && active?.dataset.action;
  const focusSelector = action ? ['action', 'mode', 'kind', 'type', 'day', 'shift'].filter(key => key in active.dataset)
    .map(key => `[data-${key}="${CSS.escape(active.dataset[key])}"]`).join('') : null;
  const views = { today: todayPage, library: libraryView, review: reviewView, records: recordsView, settings: settingsView, groups: groupView };
  APP.innerHTML = views[pageName]();
  const exam = document.querySelector('#exam-summary');
  exam.hidden = !state.settings;
  if (state.settings) exam.querySelector('strong').textContent = `${shortDate(state.settings.examDate)}${state.settings.examDate === ORIGINAL_DATES.examDate ? ' · 上午' : ''}`;
  document.querySelectorAll('[data-nav]').forEach(link => {
    if (link.dataset.nav === pageName || (pageName === 'groups' && link.dataset.nav === 'library')) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  if (pageName === 'library') renderLibraryList();
  if (focusSelector) APP.querySelector(`${focusSelector}:not(:disabled)`)?.focus({ preventScroll: true });
}

function navigate() {
  const [requested] = location.hash.slice(1).split('/');
  pageName = !state.settings ? 'settings' : ['today','library','review','records','settings','groups'].includes(requested) ? requested : 'today';
  render();
  window.scrollTo(0, 0);
}

function shuffled(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildQuiz() {
  const previous = getRecord(day).quiz;
  if (previous?.ids.length && previous.index < previous.ids.length) return previous;
  const eligible = CARDS.filter(card => dayFor(card) <= day);
  const sampleSizes = day === 7 ? { word: 60, term: 20, template: 6 } : { word: 18, term: 5, template: 1 };
  const ids = Object.entries(sampleSizes).flatMap(([kind, cap]) => {
    const category = eligible.filter(card => card.kind === kind);
    if (kind === 'template' && day === 7) {
      return [...new Set(category.map(card => card.group))].map(group => {
        const subset = shuffled(category.filter(card => card.group === group));
        return (subset.find(card => state.cards[card.id]?.grade === 'wrong') || subset[0]).id;
      });
    }
    const selected = [];
    const add = (list, limit) => {
      for (const card of shuffled(list).filter(card => !selected.includes(card)).slice(0, Math.max(0, limit))) selected.push(card);
    };
    const weak = category.filter(card => ['unsure','wrong'].includes(state.cards[card.id]?.grade));
    if (day < 7) add(category.filter(card => dayFor(card) === day), Math.ceil(cap * .65));
    add(weak, Math.min(cap - selected.length, Math.ceil(cap * .45)));
    if (day < 7) add(category.filter(card => dayFor(card) < day && state.cards[card.id]), cap - selected.length);
    add(category, cap - selected.length);
    return selected.map(card => card.id);
  });
  const quiz = { ids, index: 0, good: 0 };
  record(day).quiz = quiz;
  save();
  return quiz;
}

function startSession(mode, kind, cardId) {
  const quiz = mode === 'quiz' ? buildQuiz() : null;
  let deck;
  if (quiz) deck = quiz.ids.map(id => BY_ID.get(id));
  if (mode === 'new') deck = newCards().filter(card => !kind || card.kind === kind);
  if (mode === 'review') deck = kind === 'weak' ? weakCards() : dueCards();
  if (mode === 'card') deck = [BY_ID.get(cardId)].filter(Boolean);
  if (!deck?.length) { toast('这个队列暂时没有卡片。'); return; }
  session = { mode, deck, index: quiz?.index || 0, good: quiz?.good || 0, revealed: false, attempt: '' };
  renderDialog();
  DIALOG.showModal();
}

function renderDialog() {
  const { mode, deck, index, good, revealed, attempt } = session;
  const card = deck[index];
  DIALOG.innerHTML = `<div class="study-inner"><div class="study-top"><div><h2 id="study-title">${MODE_NAMES[mode]}</h2><p>第 ${day} 天 · ${card ? `${index + 1} / ${deck.length}` : '本组已完成'}</p></div><button class="btn" data-action="close-study">关闭</button></div>
    <progress class="meter" aria-label="本组进度" value="${index}" max="${deck.length}"></progress>
    ${card ? `<section class="flashcard"><p class="meta">${KINDS[card.kind]}${card.group ? ` · ${esc(card.group)}` : ''}</p><h3 class="${card.kind === 'word' ? 'latin' : ''}">${esc(card.prompt)}</h3></section>
      ${revealed ? `<div class="answer-box"><strong>参考答案</strong><p>${esc(card.answer)}</p>${card.note ? `<p class="meta">${esc(card.note)}</p>` : ''}${attempt ? `<p class="meta">你的作答 ${esc(attempt)}</p>` : ''}</div>
      <div class="grade-row">${Object.entries(MARKS).map(([grade, label]) => `<button class="btn ${grade === 'good' ? 'primary' : grade === 'wrong' ? 'warn' : ''}" data-action="grade" data-grade="${grade}">${label}</button>`).join('')}</div>` : `
      ${mode === 'quiz' ? `<label class="form-label">你的作答<textarea id="attempt" maxlength="1600" placeholder="${card.kind === 'word' ? '先写出中文意思' : '先写出你记得的英文'}"></textarea></label><p class="meta" id="attempt-help" role="alert" hidden>先写出你记得的内容，也可以点「想不起来」。</p>` : `<p class="muted">${card.kind === 'word' ? '先回想中文意思，再翻开卡片。' : '先回想英文，再翻开卡片。'}</p>`}
      <div class="btn-group"><button class="btn primary" data-action="reveal">${mode === 'quiz' ? '对照答案' : '翻开卡片'}</button>${mode === 'quiz' ? '<button class="btn" data-action="reveal-empty">想不起来</button>' : ''}</div>`}` :
      `<section class="flashcard"><h3>完成 ${deck.length} 张</h3><p>记得 ${good} 张，模糊或忘了的卡片已纳入复习。</p></section><button class="btn primary" data-action="close-study">返回学习站</button>`}
    </div>`;
}

function reveal(skip) {
  if (!session || session.revealed || !session.deck[session.index]) return;
  const input = DIALOG.querySelector('#attempt');
  if (input && !skip && !input.value.trim()) {
    DIALOG.querySelector('#attempt-help').hidden = false;
    input.focus();
    return;
  }
  session.attempt = input?.value.trim() || '';
  session.revealed = true;
  renderDialog();
  DIALOG.querySelector('[data-grade="good"]')?.focus();
}

function recordCardGrade(card, grade, practiceDay, increment = 1) {
  const previous = state.cards[card.id];
  const remembered = grade === 'good';
  const lastDay = Math.max(practiceDay, previous?.lastDay || 0);
  const firstDay = previous?.firstDay || practiceDay;
  const spacedDay = firstDay + 3 > lastDay ? firstDay + 3 : lastDay + 3;
  state.cards[card.id] = {
    grade, lastDay, firstDay,
    due: remembered ? spacedDay : lastDay + 1,
    seen: (previous?.seen || 0) + increment,
  };
  return remembered;
}

function gradeCard(grade) {
  if (!session?.revealed || !(grade in MARKS)) return;
  const remembered = recordCardGrade(session.deck[session.index], grade, day);
  session.index++;
  if (remembered) session.good++;
  if (session.mode === 'quiz') {
    record(day).quiz.index = session.index;
    record(day).quiz.good = session.good;
  }
  save();
  session.revealed = false;
  session.attempt = '';
  renderDialog();
  (DIALOG.querySelector('#attempt') || DIALOG.querySelector('[data-action="reveal"]') || DIALOG.querySelector('.study-inner > .btn'))?.focus();
}

function toggleTimer() {
  const saved = record(day);
  if (saved.timer?.until) saved.timer = { left: timerLeft() };
  else saved.timer = { until: Date.now() + (saved.timer?.left || plan().timer * 60000) };
  save();
  render();
}

function exportProgress() {
  if (!state.settings) return;
  const payload = { format: BACKUP_FORMAT, version: 1, exportedAt: new Date().toISOString(), state };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `四级学习进度-${TODAY_FORMAT.format(new Date())}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function cleanBackup(payload) {
  const saved = payload?.state;
  const validObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
  if (payload?.format !== BACKUP_FORMAT || payload.version !== 1 || !validDates(saved?.settings) ||
      !validObject(saved.cards) || !validObject(saved.days)) throw new Error('请选择本学习站导出的进度文件。');

  const cards = {};
  for (const [id, card] of Object.entries(saved.cards)) {
    if (!BY_ID.has(id) || !card || !Object.hasOwn(MARKS, card.grade) ||
        !integer(card.lastDay, 1, 7) || !integer(card.due, 2, 10) || !integer(card.seen, 1, 1000000)) continue;
    cards[id] = { grade: card.grade, lastDay: card.lastDay, due: card.due, seen: card.seen,
      firstDay: integer(card.firstDay, 1, card.lastDay) ? card.firstDay : card.lastDay };
  }
  const days = {};
  for (const { day: date, timer } of PLANS) {
    const item = saved.days[date];
    if (!validObject(item)) continue;
    const result = days[date] = {};
    for (const key of ['courseDone', 'exerciseDone', 'skipListening']) if (typeof item[key] === 'boolean') result[key] = item[key];
    for (const key of ['courseTime', 'exerciseTime']) if (typeof item[key] === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$|^$/.test(item[key])) result[key] = item[key];
    for (const [key, limit] of [['checkpoint', 160], ['exerciseNote', 2500]]) if (typeof item[key] === 'string') result[key] = item[key].slice(0, limit);
    const quiz = item.quiz;
    if (Array.isArray(quiz?.ids) && quiz.ids.length && quiz.ids.length <= 86 &&
      new Set(quiz.ids).size === quiz.ids.length && quiz.ids.every(id => BY_ID.has(id)) &&
      integer(quiz.index, 0, quiz.ids.length) && integer(quiz.good, 0, quiz.index)) {
      result.quiz = { ids: quiz.ids, index: quiz.index, good: quiz.good };
    }
    if (integer(item.timer?.until, 1, Date.now() + timer * 60000)) result.timer = { until: item.timer.until };
    else if (integer(item.timer?.left, 0, timer * 60000)) result.timer = { left: item.timer.left };
  }
  return { settings: { startDate: saved.settings.startDate, examDate: saved.settings.examDate }, cards, days,
    groupProgress: groupPractice?.cleanRecord(saved.groupProgress, validISODate) || {} };
}

function openPlan() {
  day = Math.min(7, Math.max(1, currentDay()));
  deliveredReminders.clear();
  if (location.hash !== '#today') location.hash = 'today';
  else navigate();
  checkReminders();
}

async function importProgress(file) {
  if (!file) return;
  try {
    if (file.size > 2 * 1024 * 1024) throw new Error('进度文件过大，请选择本学习站导出的 JSON 文件。');
    let payload;
    try { payload = JSON.parse(await file.text()); }
    catch { throw new Error('无法读取文件，请选择本学习站导出的 JSON 文件。'); }
    const next = cleanBackup(payload);
    if ((Object.keys(state.cards).length || Object.keys(state.days).length || Object.keys(state.groupProgress).length) &&
      !window.confirm('导入会替换此浏览器已有的学习进度。确定导入吗？')) return;
    state = next;
    save();
    openPlan();
    toast('进度已导入。');
  } catch (error) {
    toast(error.message || '这个进度文件无法导入。');
  }
}

APP.addEventListener('submit', event => {
  if (event.target.id === 'group-answer-form') {
    event.preventDefault();
    submitGroupAnswer(event.target.elements.answer.value);
    return;
  }
  if (event.target.id !== 'schedule-form') return;
  event.preventDefault();
  const form = new FormData(event.target);
  const next = { startDate: form.get('startDate'), examDate: form.get('examDate') };
  if (!validDates(next)) {
    const message = APP.querySelector('#date-feedback');
    message.textContent = '请填写有效日期，考试日应在开学日当天或之后。';
    message.hidden = false;
    event.target.elements.examDate.focus();
    return;
  }
  state.settings = next;
  save();
  openPlan();
});

document.addEventListener('click', event => {
  const trigger = event.target.closest('[data-action]');
  if (!trigger || trigger.disabled) return;
  const { action, mode, kind, card, type } = trigger.dataset;
  if (action.startsWith('group-')) {
    handleGroupAction(action);
    return;
  }
  switch (action) {
    case 'day':
      day = Number(trigger.dataset.day);
      render();
      if (!trigger.classList.contains('day-tab')) window.scrollTo(0, 0);
      break;
    case 'view-date': day = Number(trigger.dataset.day); location.hash = 'today'; break;
    case 'start': startSession(mode, kind, card); break;
    case 'close-study': DIALOG.close(); break;
    case 'reveal': reveal(false); break;
    case 'reveal-empty': reveal(true); break;
    case 'grade': gradeCard(trigger.dataset.grade); break;
    case 'done': {
      const saved = record(day);
      const flag = `${type}Done`;
      saved[flag] = !saved[flag];
      if (type === 'exercise' && saved[flag]) delete saved.timer;
      save();
      render();
      break;
    }
    case 'timer': toggleTimer(); break;
    case 'reset-timer': delete record(day).timer; save(); render(); break;
    case 'library-kind': libraryKind = kind; libraryPage = 1; render(); break;
    case 'library-page': libraryPage += Number(trigger.dataset.shift); renderLibraryList(); break;
    case 'clear-search': query = ''; libraryPage = 1; render(); APP.querySelector('#library-search').focus(); break;
    case 'export-progress': exportProgress(); break;
    case 'reload': location.reload(); break;
  }
});

APP.addEventListener('input', event => {
  const field = event.target;
  if (field.id === 'library-search') {
    query = field.value;
    libraryPage = 1;
    renderLibraryList();
  } else if (field.dataset.field && !['time', 'checkbox'].includes(field.type)) {
    record(day)[field.dataset.field] = field.value;
    save();
  }
});

APP.addEventListener('change', event => {
  const field = event.target;
  if (field.id === 'import-progress') {
    const file = field.files?.[0];
    if (!file) return;
    const feedback = APP.querySelector('#import-feedback');
    feedback.hidden = false;
    field.disabled = true;
    importProgress(file).finally(() => {
      if (!field.isConnected) return;
      field.disabled = false;
      feedback.hidden = true;
    });
    field.value = '';
    return;
  }
  if (field.dataset.field && ['time', 'checkbox'].includes(field.type)) {
    record(day)[field.dataset.field] = field.type === 'checkbox' ? field.checked : field.value;
    save();
    if (field.type === 'time') {
      toast(field.value ? `提醒已设为 ${field.value}` : '这条提醒已关闭');
      checkReminders();
    }
  }
});

DIALOG.addEventListener('close', () => { session = null; render(); });
window.addEventListener('hashchange', navigate);
window.addEventListener('storage', event => {
  if (event.key === STORAGE && !DIALOG.open) { state = safeLoad(); navigate(); }
});
document.addEventListener('visibilitychange', () => { tick(); checkReminders(); });
setInterval(tick, 1000);
setInterval(checkReminders, 15000);
navigate();
checkReminders();

if (location.protocol !== 'file:' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => {
    offlineReady = true;
    const status = document.querySelector('#offline-status');
    if (status) status.textContent = '已缓存学习站，可用同一浏览器离线打开。';
  }).catch(() => {});
}
