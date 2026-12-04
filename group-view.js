'use strict';

const GROUP_LABELS = { term: '翻译热词', template: '写作句式', quote: '写作金句' };
const RESULT_LABELS = { correct: '答对', wrong: '答错', close: '意思接近', skip: '跳过' };

function groupLink(kind, studyDay = day, number) {
  return `#groups/${kind}/study/${studyDay}${number ? `/${number}` : ''}`;
}

function groupContext() {
  const [, requested, mode, suffix, specified] = location.hash.slice(1).split('/');
  const kind = GROUP_KINDS.includes(requested) ? requested : 'term';
  const data = state.groupProgress[kind] || { sessions: {}, reviews: {}, accepted: {} };
  const today = TODAY_FORMAT.format(new Date());
  const yesterday = shiftDate(today, -1);
  if (mode === 'review') {
    const date = Number.isFinite(dateNumber(suffix)) && suffix < today ? suffix : yesterday;
    return { kind, data, today, yesterday, date, review: true, active: data.reviews[date] };
  }
  const studyDay = Number(suffix) >= 1 && Number(suffix) <= 7 && Number.isInteger(Number(suffix)) ? Number(suffix) : day;
  const batches = groupPractice.dayGroups(kind, studyDay);
  const started = batches.filter(item => data.sessions[item.number]);
  const fallback = started.at(-1) || batches[0];
  const requestedIndex = batches.findIndex(item => item.number === Number(specified));
  const allowed = requestedIndex >= 0 && (requestedIndex === 0 || groupPractice.finished(data.sessions[batches[requestedIndex - 1].number]));
  const group = allowed ? batches[requestedIndex] : fallback;
  return { kind, data, today, yesterday, studyDay, batches, group, active: group && data.sessions[group.number] };
}

function groupTabs(ctx) {
  const selectedDay = ctx.studyDay || day;
  return `<div class="tabs group-tabs" aria-label="练习类别">${Object.entries(GROUP_LABELS).map(([kind, label]) =>
    `<a class="btn" href="${ctx.review ? `#groups/${kind}/review` : groupLink(kind, selectedDay)}" ${ctx.kind === kind ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</div>
    <div class="tabs group-tabs" aria-label="练习方式"><a class="btn" href="${groupLink(ctx.kind, selectedDay)}" ${ctx.review ? '' : 'aria-current="page"'}>分组学习</a>
    <a class="btn" href="#groups/${ctx.kind}/review" ${ctx.review ? 'aria-current="page"' : ''}>复习昨天的${GROUP_LABELS[ctx.kind]}</a></div>`;
}

function groupDayTabs(ctx) {
  return `<div class="days" aria-label="选择学习日">${PLANS.map(item => {
    const [, month, date] = dayDate(item.day).split('-').map(Number);
    return `<a class="day-tab" href="${groupLink(ctx.kind, item.day)}" ${ctx.studyDay === item.day ? 'aria-current="date"' : ''}>
      <strong>${month}/${date}</strong><span>${dayName(item.day)}</span></a>`;
  }).join('')}</div>`;
}

function groupNames(ids, kind) {
  return ids.map(id => {
    const card = BY_ID.get(id);
    return card && card.kind === kind ? card.prompt : '';
  }).filter(Boolean).join('、') || '无';
}

function progressText(ctx) {
  const { kind, active, review, date, studyDay, group, data } = ctx;
  const dates = [...new Set(Object.values(data.sessions).map(item => item.date))].sort();
  const lists = dates.map(value => `${value} 首次未答对：${groupNames(groupPractice.daily(kind, data, value), kind)}`);
  const current = review ? `${active.date}｜${GROUP_LABELS[kind]}｜复习 ${date} 已完成｜${active.round} 轮` :
    `${active.date}｜${GROUP_LABELS[kind]}｜计划第 ${studyDay} 天、第 ${group.number} 组完成｜${active.round} 轮`;
  const misses = review ? '' : `\n本组新内容首次未答对：${groupNames(groupPractice.firstMisses(kind, active), kind)}`;
  return `四级冲刺学习站\n${current}${misses}${lists.length ? `\n${lists.join('\n')}` : ''}`;
}

function roundReport(result, names, title) {
  return `<div class="group-report"><h3>${title}</h3><ul class="group-stats">${Object.entries(RESULT_LABELS).map(([key, label]) =>
    `<li><strong>${result.counts[key]}</strong> ${label}</li>`).join('')}</ul><p>未答对：${esc(names(result.missed))}</p></div>`;
}

function renderGroupRound(ctx) {
  const label = ctx.review ? `复习 ${ctx.date}` : `第 ${ctx.studyDay} 天 · ${GROUP_LABELS[ctx.kind]}`;
  const next = ctx.group && ctx.batches[ctx.batches.indexOf(ctx.group) + 1];
  const names = ids => groupNames(ids, ctx.kind);
  const studyCards = ctx.review ? groupPractice.cardsFor(groupPractice.daily(ctx.kind, ctx.data, ctx.date)) : ctx.group.cards;
  const finish = () => `
    <h3>${ctx.review ? '复习完成' : '本组完成'}</h3>
    ${ctx.review ? '' : `<p>本组新内容首次未答对：${esc(names(groupPractice.firstMisses(ctx.kind, ctx.active)))}</p>`}
    ${practiceCopyField(progressText(ctx))}
    <div class="btn-group"><button class="btn" data-action="group-copy">复制进度记录</button>
      ${!ctx.review && next ? `<a class="btn primary" href="${groupLink(ctx.kind, ctx.studyDay, next.number)}">开始下一组</a>` : ''}
      <a class="btn" href="#settings">导出完整进度</a></div>`;
  return renderPracticeRound(groupPractice, ctx.active, label, names, { finish, studyCards, reviewing: ctx.review });
}

function practiceCopyField(value) {
  return `<label class="form-label">可复制的进度记录<textarea id="group-progress-copy" rows="4" readonly>${esc(value)}</textarea></label>`;
}

function answerComparison(answer, attempt) {
  const yours = attempt ? `<div class="answer-attempt"><dt>你的作答</dt><dd>${esc(attempt)}</dd></div>` : '';
  return `<dl class="answer-comparison">${yours}<div class="answer-reference"><dt>参考答案</dt><dd>${esc(answer)}</dd></div></dl>`;
}

function renderStudyList(cards, mistakes) {
  return `<ol class="group-words">${cards.map(card => {
    const word = card.kind === 'word';
    const mistake = mistakes?.get(card.id);
    const status = mistake?.result === 'skip' ? '本轮跳过' : mistake && !mistake.input ? '原作答未保存' : '';
    const answer = mistake ? answerComparison(card.answer, mistake.input) : `<p lang="${word ? 'zh-CN' : 'en'}">${esc(card.answer)}</p>`;
    return `<li>${card.number ? `<span class="group-item-index">${card.number}</span>` : ''}<div>
      <strong lang="${word ? 'en' : 'zh-CN'}">${esc(card.prompt)}</strong>
      ${status ? `<p class="meta">${status}</p>` : ''}${answer}</div></li>`;
  }).join('')}</ol>`;
}

function renderRoundStudyList(engine, active, missed, studyCards, reviewing) {
  const studyIds = new Set(studyCards.map(card => card.id));
  const missedIds = new Set(missed);
  const mistakes = new Map(active.queue.map((id, index) => [id, {
    result: active.answers[index], input: active.wrongAnswers?.[index],
  }]));
  const priority = studyCards.filter(card => missedIds.has(card.id));
  priority.push(...engine.cardsFor(missed).filter(card => !studyIds.has(card.id)));
  const other = studyCards.filter(card => !missedIds.has(card.id));
  return `<section class="round-study" aria-labelledby="round-study-title">
    <h3 id="round-study-title">${reviewing ? '本次复习内容' : '今日所背内容'}</h3>
    ${priority.length ? `<section class="round-study-misses" aria-label="本轮未答对"><h4>本轮未答对 · ${priority.length} 条</h4>${renderStudyList(priority, mistakes)}</section>` : ''}
    ${other.length ? `${priority.length ? `<h4>${reviewing ? '本次复习的其他内容' : '今日其他内容'}</h4>` : ''}${renderStudyList(other)}` : ''}
  </section>`;
}

function renderPracticeRound(engine, active, label, names, { finish, studyCards, reviewing }) {
  const card = engine.current(active);
  const last = engine.last(active);
  const header = `<div class="panel-head">${panelTitle(label, '✓')}<span class="tag">第 ${active.round} 轮</span></div>`;
  const feedback = last ? `<div class="group-feedback ${last.result === 'correct' ? 'group-feedback-correct' : 'group-feedback-miss'}" role="status"><strong>${esc(last.card.prompt)} · ${RESULT_LABELS[last.result]}</strong>
    ${last.result === 'correct' ? '' : answerComparison(last.card.answer, last.input)}
    ${['wrong', 'close'].includes(last.result) ? '<button class="btn" type="button" data-action="group-correct" title="把刚才的正确同义表达加入本机判分">更正为答对</button>' : ''}</div>` : '';
  if (card) {
    const prefix = `${active.answers.length + 1}/${active.queue.length}：`;
    const prompt = `${prefix}${card.prompt}${card.kind === 'word' ? ' 是什么意思？' : ''}`;
    return `<section class="panel group-panel">${header}${feedback}
      <form id="group-answer-form" class="group-answer-form">
        <h3 id="group-question">${esc(prompt)}</h3>
        <textarea class="field" aria-labelledby="group-question" id="group-answer" name="answer" maxlength="350" rows="2" required></textarea>
        <div class="btn-group"><button class="btn primary" type="submit" aria-keyshortcuts="Control+Enter" title="快捷键 Ctrl+Enter">提交答案</button><button class="btn" type="button" data-action="group-skip">跳过</button></div>
      </form>
    </section>`;
  }

  const result = engine.report(active);
  const done = engine.finished(active);
  return `<section class="panel group-panel">${header}${feedback}
    ${active.first ? roundReport(active.first, names, '首轮结果') : ''}
    ${roundReport(result, names, active.round === 1 ? '首轮结果' : `第 ${active.round} 轮补测结果`)}
    ${done ? `<div class="group-finish">${finish()}</div>` :
      `<div class="btn-group"><button class="btn primary" data-action="group-retry">开始第 ${active.round + 1} 轮补测（${result.missed.length} 道）</button></div>`}
    ${renderRoundStudyList(engine, active, result.missed, studyCards, reviewing)}
    </section>`;
}

function renderGroupLesson(ctx) {
  if (!ctx.group) return `<section class="panel"><h2>第 ${ctx.studyDay} 天</h2><p>今天安排复习和抽测。也可以选择前面的日期，回看当天学过的内容。</p><div class="btn-group"><a class="btn primary" href="#groups/${ctx.kind}/review">复习昨天的${GROUP_LABELS[ctx.kind]}</a></div></section>`;
  const { cards } = ctx.group;
  return `<section class="panel group-panel"><div class="panel-head">${panelTitle(GROUP_LABELS[ctx.kind], 'Aa')}<span class="tag">${cards.length} 条</span></div>
    <p>按当天计划看中文和英文。检测时填写英文。${ctx.kind === 'template' ? '句式里的省略处可用省略号或填入示例。' : ''}</p>
    ${renderStudyList(cards)}
    <div class="btn-group"><button class="btn primary" data-action="group-start">学完了，开始检测</button></div></section>`;
}

function groupView() {
  if (!groupPractice) return `${heading('分组学习', '练习脚本暂时加载失败。')}<button class="btn primary" data-action="reload">重新加载</button>`;
  const ctx = groupContext();
  const direction = '汉译英';
  const pending = Object.entries(ctx.data.reviews).filter(([date, item]) => date !== ctx.date && !groupPractice.finished(item));
  const old = pending.length ? `<div class="tabs group-tabs" aria-label="待完成复习">${pending.map(([date]) =>
    `<a class="btn" href="#groups/${ctx.kind}/review/${date}">继续 ${date} 复习</a>`).join('')}</div>` : '';
  if (ctx.review) {
    const missed = groupPractice.daily(ctx.kind, ctx.data, ctx.date);
    return `${heading('第二天复习', `${GROUP_LABELS[ctx.kind]} · ${direction} · 复习 ${ctx.date} 首次没答对的内容。`)}${groupTabs(ctx)}${old}${ctx.active ? renderGroupRound(ctx) :
      `<section class="panel group-panel"><div class="panel-head">${panelTitle('待复习', '↺')}<span class="tag">${missed.length} 条</span></div><p>${missed.length ? '上一天各组首次未答对的内容已经去重，补测时答对的也会复习。' : '这一天没有首次未答对的记录。'}</p>
      <div class="btn-group"><button class="btn primary" data-action="group-start" ${missed.length ? '' : 'disabled'}>开始复习</button></div></section>`}`;
  }
  return `${heading('分组学习', `${GROUP_LABELS[ctx.kind]} · ${direction} · 按第 ${ctx.studyDay} 天的学习计划`)}${groupTabs(ctx)}${groupDayTabs(ctx)}
    ${ctx.active ? renderGroupRound(ctx) : renderGroupLesson(ctx)}`;
}

function refreshGroup(focusAnswer = false) {
  save();
  render();
  if (focusAnswer) (APP.querySelector('#group-answer') || APP.querySelector('[data-action="group-retry"], [data-action="group-copy"]'))?.focus({ preventScroll: true });
}

function submitGroupAnswer(value) {
  const ctx = groupContext();
  if (!ctx.active) return;
  const card = groupPractice.current(ctx.active);
  if (!card) return;
  const outcome = groupPractice.answer(ctx.active, value, ctx.data.accepted[card.id]);
  if (!outcome) { toast('请输入答案，或点击「跳过」。'); return; }
  const date = Math.min(7, Math.max(1, currentDay()));
  recordCardGrade(card, { correct: 'good', wrong: 'wrong', close: 'unsure', skip: 'wrong' }[outcome], date);
  refreshGroup(true);
}

async function copyGroupProgress() {
  const input = APP.querySelector('#group-progress-copy');
  if (!input) return;
  try {
    await navigator.clipboard.writeText(input.value);
    toast('进度记录已复制。');
  } catch {
    input.focus();
    input.select();
    toast('已选中进度记录，可以使用浏览器的复制操作。');
  }
}

function handleGroupAction(action) {
  const ctx = groupContext();
  if (action === 'group-skip') return submitGroupAnswer('跳过');
  if (action === 'group-start' && !ctx.active) {
    const data = state.groupProgress[ctx.kind] ||= ctx.data;
    if (ctx.review) {
      const ids = groupPractice.daily(ctx.kind, data, ctx.date);
      if (!ids.length) return;
      data.reviews[ctx.date] = groupPractice.start(ids, ctx.today);
    } else if (ctx.group) {
      const previous = data.sessions[ctx.group.number - 1];
      const missed = previous ? groupPractice.firstMisses(ctx.kind, previous) : [];
      data.sessions[ctx.group.number] = groupPractice.startGroup(ctx.kind, ctx.group.number, ctx.today, missed);
    }
    refreshGroup(true);
  }
  if (action === 'group-retry' && ctx.active && groupPractice.retry(ctx.active)) refreshGroup(true);
  if (action === 'group-correct' && ctx.active) {
    const last = groupPractice.last(ctx.active);
    if (!last || !['wrong','close'].includes(last.result)) return;
    if (last.input) {
      const previous = ctx.data.accepted[last.card.id] || [];
      ctx.data.accepted[last.card.id] = [...new Set([last.input, ...previous])].slice(0, 12);
    }
    groupPractice.revise(ctx.active);
    recordCardGrade(last.card, 'good', Math.min(7, Math.max(1, currentDay())), 0);
    refreshGroup(true);
  }
}
