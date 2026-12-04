'use strict';

const DICTIONARY_VERSION = 'shortcut-1';
const SOURCE_SYLLABUS = 'https://cet.neea.edu.cn/res/Home/1704/55b02330ac17274664f06d9d3db8249d.pdf#page=20';
const dictionaryShards = new Map();
let lookup = null;

function wordKey(value) {
  return String(value ?? '').normalize('NFKC').trim().toLowerCase().replace(/[‘’]/g, "'")
    .replace(/[\u2010\u2011]/g, '-').replace(/\s+/g, ' ');
}

function validWord(value) {
  return value.length <= 90 && /^[a-z][a-z0-9.' /-]*$/i.test(value);
}

function getWordLevel(key, lemma = '') {
  if (typeof CET_LEVELS === 'undefined') return '词级暂不可查';
  const title = { 4: '四级', 6: '六级', 46: '四级与六级' };
  if (CET_LEVELS[key] === 46) return '同拼写见于四级和六级';
  if (Object.hasOwn(CET_LEVELS, key)) return `${title[CET_LEVELS[key]]}大纲词`;
  if (typeof CET_DERIVATIVE_LEVELS !== 'undefined' && Object.hasOwn(CET_DERIVATIVE_LEVELS, key)) {
    return `列在${title[CET_DERIVATIVE_LEVELS[key]]}大纲词目下`;
  }
  if (lemma && Object.hasOwn(CET_LEVELS, lemma)) return `原形为${title[CET_LEVELS[lemma]]}大纲词`;
  return '大纲未单列';
}

async function dictionaryEntry(key) {
  if (location.protocol === 'file:' && typeof OFFLINE_DICTIONARY !== 'undefined') {
    return Object.hasOwn(OFFLINE_DICTIONARY, key) ? OFFLINE_DICTIONARY[key] : null;
  }
  const prefix = key.match(/^[a-z]{1,2}/)[0];
  if (!dictionaryShards.has(prefix)) {
    const request = fetch(`dictionary/${prefix}.json?v=${DICTIONARY_VERSION}`, { signal: AbortSignal.timeout(8000) })
      .then(response => {
        if (response.status === 404) return {};
        if (!response.ok) throw new Error('Dictionary unavailable');
        return response.json();
      })
      .catch(error => { dictionaryShards.delete(prefix); throw error; });
    dictionaryShards.set(prefix, request);
  }
  const shard = await dictionaryShards.get(prefix);
  return Object.hasOwn(shard, key) ? shard[key] : null;
}

function cleanVocabulary(input) {
  const entries = Object.create(null);
  for (const [key, entry] of Object.entries(input?.entries || {})) {
    if (key !== wordKey(key) || !validWord(key) || !validISODate(entry?.added) ||
        typeof entry.answer !== 'string' || !entry.answer.trim()) continue;
    entries[key] = {
      answer: entry.answer.trim().slice(0, 350), added: entry.added,
      context: typeof entry.context === 'string' ? entry.context.trim().slice(0, 500) : '',
      removed: entry.removed === true,
      accepted: Array.isArray(entry.accepted) ? [...new Set(entry.accepted.filter(value =>
        typeof value === 'string' && value.trim() && value.length <= 350))].slice(0, 12) : [],
    };
  }
  const eligible = new Set(Object.keys(entries));
  const study = Object.create(null);
  for (const [date, rounds] of Object.entries(input?.study || {})) {
    if (!validISODate(date) || !Array.isArray(rounds)) continue;
    study[date] = rounds.flatMap(item => {
      const round = cleanPracticeSession(item, eligible, validISODate);
      if (round?.date !== date || !Array.isArray(item.initial)) return [];
      const initial = [...new Set(item.initial.filter(id => eligible.has(id)))];
      if (!round.queue.every(id => initial.includes(id)) || round.first?.missed.some(id => !initial.includes(id))) return [];
      return [{ ...round, initial }];
    });
  }
  const review = Object.create(null);
  for (const [date, record] of Object.entries(input?.review || {})) {
    if (!validISODate(date)) continue;
    const item = cleanPracticeSession(record, eligible, validISODate);
    if (item?.date >= date) review[date] = item;
  }
  return { entries, study, review };
}

function personalPractice() {
  const book = state.vocabulary;
  return createGroupPractice(Object.entries(book.entries).map(([key, entry]) => ({
    id: key, prompt: key, answer: entry.answer, kind: 'word',
  })));
}

function firstPersonalMisses(date, engine) {
  const book = state.vocabulary;
  return [...new Set((book.study[date] || []).flatMap(item => engine.firstReport(item).missed))]
    .filter(id => !book.entries[id].removed);
}

function personalQueue(date) {
  const book = state.vocabulary;
  const read = new Set(Object.values(book.study).flatMap(rounds => rounds.flatMap(item => item.initial)));
  return Object.keys(book.entries).filter(id => book.entries[id].added <= date && !book.entries[id].removed && !read.has(id));
}

function personalContext() {
  const book = state.vocabulary;
  const today = TODAY_FORMAT.format(new Date());
  const [, mode, requested] = location.hash.slice(1).split('/');
  const review = mode === 'review';
  const date = validISODate(requested) && requested <= today ? requested : (review ? shiftDate(today, -1) : today);
  const engine = personalPractice();
  const rounds = book.study[date] || [];
  const pending = review ? firstPersonalMisses(date, engine) : personalQueue(date);
  return { review, date, today, engine, rounds, pending, active: review ? book.review[date] : rounds.at(-1) };
}

function strippedMeaning(value) {
  return value.replace(/^(?:(?:a|ad|n|v|vi|vt|adj|adv|prep|conj|pron|interj|int|num|abbr|art|aux|pl)\.[\s/,]*)+/i, '').trim();
}

function lookupSearch() {
  return `<form id="word-search-form" class="lookup-form">
    <label for="word-search">英文单词或短语</label>
    <div class="search-row"><input class="field" id="word-search" name="term" type="search" maxlength="90" required autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="例如 address 或 account for" value="${esc(lookup?.key)}">
      <button class="btn primary" type="submit">查词</button></div></form>
    <p id="word-search-status" class="meta" role="status" ${lookup ? '' : 'hidden'}>${lookupMessage()}</p>`;
}

function lookupMessage() {
  if (lookup?.loading) return '正在查词…';
  if (lookup?.invalid) return '请输入英文单词或短语。';
  if (lookup?.error) return '词典加载失败，可以重试或手动填写释义。';
  if (lookup?.key && !lookup.glosses.length) return '内置词典暂未找到释义，可以手动添加。';
  return lookup?.glosses.length ? '已找到释义，选一个真题中的意思。' : '';
}

function wordEditor() {
  if (!lookup?.key || lookup.invalid || lookup.loading) return '';
  const { key, canonical, glosses, example, phrases } = lookup;
  const saved = state.vocabulary.entries[canonical];
  const active = saved && !saved.removed;
  const selected = active ? saved.answer : strippedMeaning(glosses[0] || '');
  return `<article class="lookup-result">
    <div class="panel-head"><div><h2 lang="en">${esc(key)}</h2>${canonical !== key ? `<p class="meta">原形 <span lang="en">${esc(canonical)}</span></p>` : ''}</div>
      <span class="tag">${getWordLevel(key, canonical !== key ? canonical : '')}</span></div>
    ${glosses.length ? `<ul class="definition-list" aria-label="词典释义">${glosses.map((meaning, index) =>
      `<li><button class="definition-row" type="button" data-action="word-meaning" data-index="${index}">${esc(meaning)}</button></li>`).join('')}</ul>` : ''}
    <form id="word-save-form" class="word-editor">
      <label class="form-label" for="word-meaning">要背的中文释义<input id="word-meaning" name="meaning" value="${esc(selected.slice(0, 350))}" maxlength="350" required></label>
      <details class="context-details" ${active && saved.context ? 'open' : ''}><summary>真题原句或题号（可选）</summary>
        <textarea class="field" id="word-context" name="context" aria-label="真题原句或题号" rows="2" maxlength="500">${esc(active ? saved.context : '')}</textarea></details>
      <div class="btn-group"><button class="btn primary" type="submit">${active ? '保存修改' : '加入生词本'}</button>
        ${active ? '<button class="btn warn" type="button" data-action="word-remove">移出生词本</button>' : ''}</div>
    </form>
    ${example ? `<div class="note-card example"><strong>用例</strong><p lang="en">${esc(example)}</p></div>` : ''}
    ${phrases?.length ? `<div class="usage-list"><strong>常见搭配</strong><ul>${phrases.map(([phrase, meaning]) =>
      `<li><button class="text-link" type="button" data-action="word-edit" data-word="${esc(phrase)}" lang="en">${esc(phrase)}</button> <span class="meta">${esc(strippedMeaning(meaning.split('\n')[0]))}</span></li>`).join('')}</ul></div>` : ''}
  </article>`;
}

async function findWord(input) {
  const key = wordKey(input);
  const search = { key, invalid: !validWord(key), loading: validWord(key), glosses: [] };
  lookup = search;
  updateLookup();
  if (search.invalid) return;
  try {
    const item = await dictionaryEntry(key);
    const canonical = wordKey(item?.[1]);
    search.canonical = validWord(canonical) && !(typeof CET_LEVELS !== 'undefined' && Object.hasOwn(CET_LEVELS, key)) ? canonical : key;
    search.glosses = (item?.[0] || '').split('\n').map(line => line.trim()).filter(Boolean);
    search.example = item?.[2] || '';
    search.phrases = item?.[3];
  } catch {
    search.error = true;
    search.canonical = key;
  }
  search.loading = false;
  if (lookup === search) updateLookup();
}

function updateLookup() {
  const target = APP.querySelector('#lookup-result');
  if (!target) return;
  target.innerHTML = wordEditor();
  target.setAttribute('aria-busy', String(lookup.loading));
  const status = APP.querySelector('#word-search-status');
  status.textContent = lookupMessage();
  status.hidden = !status.textContent;
}

function saveWord(form) {
  if (!lookup?.canonical) return;
  const { entries } = state.vocabulary;
  const id = lookup.canonical;
  const answer = form.elements.meaning.value.trim();
  if (!answer) {
    form.elements.meaning.focus();
    toast('请填写要背的中文释义。');
    return;
  }
  const existing = entries[id];
  const isEdit = existing && !existing.removed;
  entries[id] = {
    answer, context: form.elements.context.value.trim(),
    added: isEdit ? existing.added : TODAY_FORMAT.format(new Date()),
    removed: false, accepted: existing?.answer === answer ? existing.accepted : [],
  };
  save();
  lookup = null;
  render();
  APP.querySelector('#word-search')?.focus();
  toast(isEdit ? `${id} 的释义已更新。` : `${id} 已加入生词本。`);
}

function wordHub() {
  const book = state.vocabulary;
  const saved = Object.keys(book.entries).filter(id => !book.entries[id].removed)
    .sort((a, b) => book.entries[b].added.localeCompare(book.entries[a].added) || a.localeCompare(b));
  const yesterday = shiftDate(TODAY_FORMAT.format(new Date()), -1);
  const misses = firstPersonalMisses(yesterday, personalPractice()).length;
  const dictionarySource = new URL('dictionary/NOTICE.md', location.href);
  const attribution = location.protocol === 'file:' ? '<a href="https://github.com/gyfy113/cet4-study-seven-days/tree/main/dictionary" target="_blank" rel="noopener">词典来源</a>'
    : `<a href="${esc(dictionarySource.href)}" target="_blank" rel="noopener">词典来源</a>`;
  return `${heading('真题生词本', '查真题里卡住的词，保存这次遇到的意思。')}
    <section class="word-lookup" aria-label="添加真题生词">${lookupSearch()}<div id="lookup-result" aria-busy="${Boolean(lookup?.loading)}">${wordEditor()}</div>
      <p class="source-line"><a href="${SOURCE_SYLLABUS}" target="_blank" rel="noopener">官方词级</a><span aria-hidden="true">·</span>${attribution}</p>
    </section>
    <section class="panel book-panel">
      <div class="panel-head"><h2>我的生词</h2><span class="tag">${saved.length} 个</span></div>
      <div class="btn-group"><a class="btn primary" href="#words/practice">检测生词</a><a class="btn" href="#words/review">复习昨天的词${misses ? `（${misses}）` : ''}</a></div>
      ${saved.length ? `<ul class="word-list">${saved.map(id => {
        const item = book.entries[id];
        return `<li class="personal-row"><div><strong lang="en">${esc(id)}</strong>
          <div>${esc(item.answer)}</div>${item.context ? `<p class="meta">${esc(item.context)}</p>` : ''}</div>
          <div class="word-row-tools"><span class="tag">${getWordLevel(id)}</span>
            <button type="button" class="btn" data-action="word-edit" data-word="${esc(id)}">编辑</button></div></li>`;
      }).join('')}</ul>` : '<p>查到合适的释义后，点「加入生词本」。</p>'}
    </section>`;
}

function personalPracticeView() {
  const ctx = personalContext();
  const { review, today, date, rounds, pending, engine, active } = ctx;
  const book = state.vocabulary;
  const dates = review
    ? [...new Set([shiftDate(today, -1), date, ...Object.keys(book.study).filter(value => value < today && firstPersonalMisses(value, engine).length)])]
      .sort().reverse()
    : [];
  const title = review ? '真题生词复习' : '真题生词检测';
  const caption = review ? `复习 ${date} 首次没有答对的词。` : '先看待测词和释义，再随机检测，一次一题。';
  const names = ids => ids.join('、') || '无';
  const label = review ? `复习 ${date}` : `${date} · 第 ${rounds.length} 组`;
  const finish = () => {
    const first = engine.firstReport(active).missed;
    return `<h3>${review ? '复习完成' : '本组完成'}</h3>
      ${practiceCopyField(`四级冲刺｜${label}｜${active.round} 轮\n首次未答对：${names(first)}`)}
      <div class="btn-group"><button class="btn" data-action="group-copy">复制进度记录</button><a class="btn" href="#words">返回生词本</a></div>`;
  };
  const studyCards = engine.cardsFor(review ? pending : rounds.flatMap(item => item.initial));
  const group = active ? renderPracticeRound(engine, active, label, names, { finish, studyCards, reviewing: review }) : '';
  const lesson = (!active || engine.finished(active)) && pending.length ? `<section class="panel">
    <div class="panel-head"><h2>${review ? '待复习' : '待检测的生词'}</h2><span class="tag">${pending.length} 个</span></div>
    ${review ? '' : renderStudyList(engine.cardsFor(pending))}
    <div class="btn-group"><button class="btn primary" data-action="group-start">${review ? '开始复习' : '学完了，开始检测'}</button></div>
  </section>` : '';
  return `${heading(title, caption, '<a class="btn" href="#words">返回生词本</a>')}
    ${dates.length > 1 ? `<div class="tabs" aria-label="选择复习日期">${dates.map(value => `<a class="btn" href="#words/review/${value}" ${value === date ? 'aria-current="page"' : ''}>${value}</a>`).join('')}</div>` : ''}
    ${!review ? unfinishedPersonalLinks(ctx) : ''}
    <div class="stack">${lesson}${group}${!group && !lesson ? `<p class="note-card">${review ? '这一天没有首次未答对的词。' : '暂时没有待检测的词，做题时可以随时收词。'}</p>` : ''}</div>`;
}

function unfinishedPersonalLinks(ctx) {
  const pending = Object.entries(state.vocabulary.study).filter(([date, rounds]) =>
    date !== ctx.date && date <= ctx.today && rounds.length && !ctx.engine.finished(rounds.at(-1)));
  return pending.length ? `<div class="tabs" aria-label="未完成的真题生词检测">${pending.map(([date]) =>
    `<a class="btn" href="#words/practice/${date}">继续 ${date} 的检测</a>`).join('')}</div>` : '';
}

function submitPersonalAnswer(value) {
  const { engine, active } = personalContext();
  const card = engine.current(active);
  if (!card) return;
  if (!engine.answer(active, value, state.vocabulary.entries[card.id].accepted)) {
    toast('请输入答案，或点击「跳过」。');
    return;
  }
  refreshGroup(true);
}

function handlePersonalAction(action) {
  const { engine, active, review, date, today, pending } = personalContext();
  const book = state.vocabulary;
  if (action === 'group-skip') return submitPersonalAnswer('跳过');
  if (action === 'group-start' && pending.length && (!active || engine.finished(active))) {
    const next = engine.start(pending, review ? today : date);
    if (review) book.review[date] = next;
    else (book.study[date] ||= []).push({ ...next, initial: next.queue.slice() });
    refreshGroup(true);
  }
  if (action === 'group-retry' && active && engine.retry(active)) refreshGroup(true);
  if (action === 'group-correct' && active) {
    const last = engine.last(active);
    if (!last || !['wrong', 'close'].includes(last.result)) return;
    const entry = book.entries[last.card.id];
    if (active.lastInput) entry.accepted = [...new Set([active.lastInput, ...entry.accepted])].slice(0, 12);
    delete active.lastInput;
    engine.revise(active);
    refreshGroup(true);
  }
}

function handleLookupAction(trigger) {
  if (trigger.dataset.action === 'word-edit') {
    APP.querySelector('#word-search').value = trigger.dataset.word;
    findWord(trigger.dataset.word);
    APP.querySelector('#word-search').focus();
  }
  if (trigger.dataset.action === 'word-meaning' && lookup && !lookup.loading) {
    const text = strippedMeaning(lookup.glosses[Number(trigger.dataset.index)] || '');
    const field = APP.querySelector('#word-meaning');
    field.value = text.slice(0, 350);
    field.focus();
  }
  if (trigger.dataset.action === 'word-remove' && lookup?.canonical && window.confirm('移出生词本？已经开始的检测和历史记录会保留。')) {
    state.vocabulary.entries[lookup.canonical].removed = true;
    lookup = null;
    save();
    render();
    APP.querySelector('#word-search')?.focus();
  }
}

function wordsView() {
  return /^#words\/(?:practice|review)(?:\/|$)/.test(location.hash) ? personalPracticeView() : wordHub();
}
