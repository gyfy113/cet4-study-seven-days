'use strict';

const GROUP_DAILY = { word: 86, term: 20, template: 3 };
const GROUP_KINDS = ['word', 'term', 'template'];
const GROUP_RESULTS = ['correct', 'wrong', 'close', 'skip'];

function createGroupPractice(cards, alternatives = {}, random = Math.random) {
  const byId = new Map(cards.map(card => [card.id, card]));
  const collections = Object.fromEntries(GROUP_KINDS.map(kind => [kind,
    cards.filter(card => card.kind === kind).sort((a, b) => a.number - b.number),
  ]));
  const batches = Object.fromEntries(GROUP_KINDS.map(kind => {
    const byDay = Array.from({ length: 7 }, () => []);
    for (const card of collections[kind]) {
      const day = Math.min(kind === 'word' ? 6 : 7, Math.ceil(card.number / GROUP_DAILY[kind]));
      byDay[day - 1].push(card);
    }
    const groups = [];
    for (const [day, entries] of byDay.entries()) {
      const size = kind === 'word' ? 24 : GROUP_DAILY[kind];
      for (let start = 0; start < entries.length; start += size) {
        groups.push({ number: groups.length + 1, day: day + 1, cards: entries.slice(start, start + size) });
      }
    }
    return [kind, groups];
  }));

  function groups(kind) {
    return batches[kind].length;
  }

  function words(kind, number) {
    return batches[kind][number - 1]?.cards || [];
  }

  function dayGroups(kind, date) {
    return batches[kind].filter(group => group.day === date);
  }

  function distinct(ids) {
    const seen = new Set();
    return ids.filter(id => {
      const key = byId.get(id)?.prompt.normalize('NFKC').trim().toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function shuffle(ids) {
    const list = [...ids];
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  function start(ids, date) {
    const queue = shuffle(distinct(ids));
    return { date, round: 1, queue, answers: [], first: null };
  }

  function startGroup(kind, number, date, previous = []) {
    return { ...start([...words(kind, number).map(card => card.id), ...previous], date), number };
  }

  function current(session) {
    return session ? byId.get(session.queue[session.answers.length]) : undefined;
  }

  function last(session) {
    const index = session.answers.length - 1;
    return index >= 0 ? { card: byId.get(session.queue[index]), result: session.answers[index] } : null;
  }

  function report(session) {
    const answers = session.answers.map((result, index) => ({ id: session.queue[index], result }));
    const counts = Object.fromEntries(GROUP_RESULTS.map(result => [result, 0]));
    for (const answer of answers) counts[answer.result]++;
    return { counts, missed: answers.filter(item => item.result !== 'correct').map(item => item.id) };
  }

  function firstReport(session) {
    return session.first || report(session);
  }

  function firstMisses(kind, session) {
    const newIds = new Set(words(kind, session.number).map(card => card.id));
    return firstReport(session).missed.filter(id => newIds.has(id));
  }

  function revise(session) {
    if (session.answers.length) session.answers[session.answers.length - 1] = 'correct';
  }

  function retry(session) {
    const result = report(session);
    if (current(session) || !result.missed.length) return false;
    if (session.round === 1) session.first = result;
    session.round++;
    session.queue = shuffle(result.missed);
    session.answers = [];
    delete session.lastInput;
    return true;
  }

  function finished(session) {
    return Boolean(session?.queue.length && !current(session) && report(session).missed.length === 0);
  }

  function daily(kind, data, date) {
    return distinct(Object.values(data.sessions).filter(item => item.date === date)
      .flatMap(item => firstMisses(kind, item)));
  }

  function answer(session, input, userMeanings = []) {
    const card = current(session);
    if (!card || !input.trim()) return null;
    const result = classifyGroupAnswer(card, input, alternatives, userMeanings);
    session.answers.push(result);
    if (result === 'wrong' || result === 'close') session.lastInput = input.trim();
    else delete session.lastInput;
    return result;
  }

  function cleanRecord(input, validDate) {
    if (!input || typeof input !== 'object') return {};
    const data = {};
    for (const kind of GROUP_KINDS) {
      const saved = input[kind];
      if (!saved || typeof saved !== 'object') continue;
      const entry = { sessions: {}, reviews: {}, accepted: {} };
      data[kind] = entry;
      for (const card of collections[kind]) {
        const aliases = saved.accepted?.[card.id];
        if (!Array.isArray(aliases)) continue;
        entry.accepted[card.id] = aliases.filter(value => typeof value === 'string' && value.trim() && value.length <= 350).slice(0, 12);
      }
      const filterIds = (list, eligible) => Array.isArray(list) ?
        [...new Set(list.filter(id => eligible.has(id)))].slice(0, eligible.size) : [];
      const pickSession = (item, eligible) => {
        if (!item || !validDate(item.date) || !Number.isSafeInteger(item.round) || item.round < 1 ||
            !Array.isArray(item.queue) || !item.queue.length || !Array.isArray(item.answers)) return null;
        const queue = distinct(filterIds(item.queue, eligible));
        if (queue.length !== item.queue.length || item.answers.length > queue.length ||
            item.answers.some(result => !GROUP_RESULTS.includes(result))) return null;
        let first = null;
        if (item.round > 1) {
          if (!item.first || !GROUP_RESULTS.every(result => Number.isInteger(item.first.counts?.[result]) &&
              item.first.counts[result] >= 0 && item.first.counts[result] <= eligible.size)) return null;
          const missed = filterIds(item.first.missed, eligible);
          if (missed.length !== item.first.counts.wrong + item.first.counts.close + item.first.counts.skip ||
              !queue.every(id => missed.includes(id))) return null;
          first = { counts: Object.fromEntries(GROUP_RESULTS.map(result => [result, item.first.counts[result]])), missed };
        }
        const clean = { date: item.date, round: item.round, queue, answers: item.answers.slice(), first };
        if (['wrong', 'close'].includes(clean.answers.at(-1)) && typeof item.lastInput === 'string') clean.lastInput = item.lastInput.slice(0, 350);
        return clean;
      };
      for (let number = 1; number <= groups(kind); number++) {
        const eligible = new Set([...words(kind, number), ...(number > 1 ? words(kind, number - 1) : [])].map(card => card.id));
        const session = pickSession(saved.sessions?.[number], eligible);
        if (session) entry.sessions[number] = { ...session, number };
      }
      for (const [date, review] of Object.entries(saved.reviews || {})) {
        if (!validDate(date)) continue;
        const eligible = new Set(collections[kind].map(card => card.id));
        const session = pickSession(review, eligible);
        if (session) entry.reviews[date] = session;
      }
    }
    return data;
  }

  return { groups, words, dayGroups, start, startGroup, current, last, report, firstReport, firstMisses, revise, retry, finished, daily, answer, cleanRecord };
}

function zhGroupMeaning(value) {
  return value.normalize('NFKC').trim().replace(/^(?:我的答案是|答案是|这个词的意思是|它的意思是|意思是|意为)[\s:：]*/, '')
    .replace(/[\s。.!！?？\-…“”"'‘’()（）]/g, '').replace(/的$/, '');
}

function enGroupMeaning(value, template = false) {
  let text = value.normalize('NFKC').toLowerCase().trim().replace(/[’‘]/g, "'")
    .replace(/\bcan't\b/g, 'cannot').replace(/\bdon't\b/g, 'do not').replace(/\blet's\b/g, 'let us')
    .replace(/\bcan not\b/g, 'cannot').replace(/\btwenty[\s-]+four\b/g, '24');
  if (template) text = text.replace(/\[[^\]]*\]|\{[^}]*\}|…+|\.{2,}|_+/g, ' @ ');
  text = text.replace(/[^a-z0-9@ ]/g, char => char === "'" ? '' : ' ').replace(/\s+/g, ' ').trim();
  return template ? text : text.replace(/^(?:the|a|an)\s+/, '');
}

function templateMatch(typed, expected) {
  if (!expected.includes('@')) return typed === expected;
  if (typed.replace(/@/g, '').replace(/\s+/g, ' ').trim() === expected.replace(/@/g, '').replace(/\s+/g, ' ').trim()) return true;
  const chunks = expected.split('@').map(piece => piece.trim());
  const input = ` ${typed} `;
  let cursor = 0;
  return chunks.every((chunk, i) => {
    if (!chunk) return true;
    const needle = ` ${chunk} `;
    const index = i === chunks.length - 1 && input.endsWith(needle) ? input.length - needle.length : input.indexOf(needle, cursor);
    if (index < cursor || (i === 0 && index !== 0) || (i === chunks.length - 1 && index + needle.length !== input.length)) return false;
    cursor = index + needle.length - 1;
    return true;
  });
}

function editDistance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, previous[j] + 1, previous[j - 1] + (a[i - 1] !== b[j - 1]));
    previous = next;
  }
  return previous[b.length];
}

function classifyGroupAnswer(card, input, alternatives, userMeanings = []) {
  if (/^(?:过|跳过|不会|想不起来|不知道|skip|pass)[\s。.!！?？]*$/i.test(input.trim())) return 'skip';
  const variants = alternatives[card.id] || alternatives[card.prompt];
  const extra = [...(typeof variants === 'string' ? variants.split('|').filter(Boolean) : []), ...userMeanings];
  const list = value => value.split(/[，,、；;\/／|\n]+/).filter(Boolean);
  if (card.kind === 'word') {
    const known = [...list(card.answer), ...extra].map(zhGroupMeaning).filter(Boolean);
    const typed = list(input).map(zhGroupMeaning).filter(Boolean);
    if (typed.some(item => known.includes(item))) return 'correct';
    return typed.some(item => known.some(meaning => item.length >= 2 && meaning.length >= 2 &&
      (meaning.includes(item) || editDistance(item, meaning) <= (meaning.length >= 5 ? 2 : 1)))) ? 'close' : 'wrong';
  }
  const template = card.kind === 'template';
  const typed = (template ? [input] : list(input)).map(value => enGroupMeaning(value, template)).filter(Boolean);
  const known = [card.answer, ...extra].map(value => enGroupMeaning(value, template));
  if (typed.some(value => known.some(key => template ? templateMatch(value, key) : value === key))) return 'correct';
  if (template) {
    const tokens = new Set((typed[0] || '').split(' '));
    return known.some(key => {
      const fixed = key.split(' ').filter(token => token !== '@');
      return fixed.filter(token => tokens.has(token)).length / fixed.length >= .7;
    }) ? 'close' : 'wrong';
  }
  return typed.some(value => known.some(key => value.length >= 4 && key.length >= 4 &&
    (key.split(' ').includes(value) || editDistance(value, key) <= Math.min(3, Math.max(1, Math.floor(key.length / 6)))))) ? 'close' : 'wrong';
}

if (typeof module === 'object' && module.exports) module.exports = { createGroupPractice, classifyGroupAnswer };
