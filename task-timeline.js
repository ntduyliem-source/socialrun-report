import {businessText} from './model.js?v=22';
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const number = value => value.toLocaleString('vi-VN');
const zones = {'Asia/Ho_Chi_Minh':'Việt Nam', 'America/Halifax':'Halifax'};
const formatters = Object.fromEntries(Object.keys(zones).map(zone => [zone, new Intl.DateTimeFormat('vi-VN', {
  timeZone:zone, day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23',
})]));
const markers = {
  passed:['✓','Đã xác nhận'], failed:['×','Lỗi'], running:['…','Đang chạy'],
  unknown:['?','Chưa xác nhận'], skipped:['—','Dừng hoặc bỏ qua'], recorded:['·','Đã ghi nhận bước'],
};
const metrics = {requested:'quota hoặc quy mô lượt', selected:'đã chọn', verified:'đã xác nhận',
  accepted:'chấp nhận theo mẫu', added:'mới thêm', heldRecipients:'lượt mời đang giữ'};

export function reportClock(at, zone) {
  if (!Number.isFinite(Date.parse(at))) return null;
  const values = Object.fromEntries(formatters[zone].formatToParts(new Date(at)).map(part => [part.type, part.value]));
  return `${values.day}/${values.month}/${values.year} ${values.hour}:${values.minute}:${values.second}`;
}

export function timeTag(at, zone) {
  const local = reportClock(at, zone);
  if (!local) return '—';
  const other = zone === 'America/Halifax' ? 'Asia/Ho_Chi_Minh' : 'America/Halifax';
  return `<time datetime="${escape(at)}" title="${escape(local)} ${zones[zone]} · ${escape(reportClock(at, other))} ${zones[other]}">${escape(local)}</time>`;
}

function evidenceLink(item) {
  if (!/^\/api\/(?:actions\/jobs|chrome\/runs)\/[\w-]+\/files\/[a-z0-9_-]+\.(?:png|json|html|txt|xml)$/.test(item?.url || '')) return '';
  return `<a href="${escape(item.url)}" target="_blank" rel="noopener noreferrer">${escape(item.label)}</a>`;
}

function eventsList(events, zone) {
  if (!events.length) return '';
  return `<ol class="timeline-events">${events.map(event => {
    const [symbol, status] = markers[event.status] || markers.recorded;
    const details = [...(event.notes || []), ...(event.evidenceSaved || []).map(label => label + ' đã lưu'), ...Object.entries(metrics).filter(([key]) => Number.isInteger(event[key]))
      .map(([key, label]) => `${number(event[key])} ${label}`)];
    if (Number.isInteger(event.expectedMedia)) details.push(Number.isInteger(event.observedMedia)
      ? `${number(event.observedMedia)}/${number(event.expectedMedia)} tệp` : `${number(event.expectedMedia)} tệp cần tải`);
    return `<li>${timeTag(event.startedAt, zone)}<span class="timeline-mark ${escape(event.status)}" aria-label="${status}" title="${status}">${symbol}</span>
      <div>${escape(businessText(event.label))}${event.errorMessage || event.reasonCode ? ` · ${escape(businessText(event.errorMessage || event.reasonCode))}` : ''}
      ${details.length ? `<small>${details.map(businessText).map(escape).join(' · ')}</small>` : ''}
      ${(event.evidence || []).map(evidenceLink).join(' ')}</div></li>`;
  }).join('')}</ol>`;
}

export function renderFlow(task, data) {
  const attempts = data?.attempts || task.timeline?.attempts || [];
  const current = attempts[0];
  if (!current?.events?.length) return '';
  const phases = new Map();
  for (const event of current.events) {
    if (!['passed', 'failed', 'running', 'unknown'].includes(event.status)) continue;
    const key = event.code || event.label;
    if (!phases.has(key)) phases.set(key, {label:event.label, results:new Map()});
    const {results} = phases.get(key);
    const previous = results.get(event.status);
    results.set(event.status, {count:(previous?.count || 0) + 1, reason:businessText(event.errorMessage || event.reasonCode) || previous?.reason});
  }
  if (!phases.size) return '';
  return `<ol class="task-flow" aria-label="Các bước lượt ${escape(current.number)}">${[...phases.values()].map(phase => {
    const marks = [...phase.results].map(([state, result]) => {
      const [symbol, status] = markers[state];
      const details = [result.count > 1 ? `${status} · ${result.count} lần` : status, result.reason].filter(Boolean).join(' · ');
      return `<span class="timeline-mark ${escape(state)}" title="${escape(details)}" aria-label="${escape(details)}">${symbol}</span>`;
    }).join('');
    return `<li>${marks}<span>${escape(businessText(phase.label))}</span></li>`;
  }).join('')}</ol>`;
}

function details(key, sections, summary, content, defaultOpen = false) {
  const isOpen = sections.get(key) ?? defaultOpen;
  return `<details class="timeline-disclosure" data-section="${escape(key)}"${isOpen ? ' open' : ''}><summary>${summary}</summary>${content}</details>`;
}

function followRows(links, task, sections, facebookLink, zone) {
  if (!links.length) return '';
  const rows = links.map(link => {
    const place = link.url?.includes('/groups/') ? 'Group' : link.url ? 'Wall' : '';
    const line = [place, link.state, Number.isInteger(link.confirmed) ? `${number(link.confirmed)} đã xác nhận` : 'Chưa đủ dữ liệu',
      link.unresolved ? `${number(link.unresolved)} chưa có biên nhận` : '', Number.isInteger(link.reactions) ? `${number(link.reactions)} reactions` : '',
      Number.isInteger(link.inviteAttempts) ? `${number(link.inviteAttempts)} lần bấm` : '', link.reloads ? `${number(link.reloads)} lần tải lại` : ''].filter(Boolean);
    const evidence = [evidenceLink({url:link.evidenceImage, label:'Ảnh'}), evidenceLink({url:link.evidenceDom, label:'DOM'})].filter(Boolean);
    return `<li>${link.startedAt ? timeTag(link.startedAt, zone) + ' · ' : ''}${facebookLink(link.url, link.postId || link.url || 'Bài chưa rõ mã')}
      · ${line.map(businessText).map(escape).join(' · ')}${link.choice ? `<small>${escape(businessText(link.choice))}</small>` : ''}${link.stopReason ? `<small>${escape(businessText(link.stopReason))}</small>` : ''}
      ${evidence.join(' ')}</li>`;
  });
  return details(task.id + ':links', sections, `${number(links.length)} link và kết quả đã ghi nhận`, `<ul class="timeline-link-summary">${rows.join('')}</ul>`);
}

function attemptBody(attempt, data, sections, zone, facebookLink) {
  const events = attempt.events || [];
  const bySource = new Map();
  for (const event of events) {
    if (!event.sourceId) continue;
    if (!bySource.has(event.sourceId)) bySource.set(event.sourceId, []);
    bySource.get(event.sourceId).push(event);
  }
  const links = new Map((data.followLinks || []).flatMap(link => (link.sourceIds || []).map(id => [id, link])));
  const sources = [...bySource].map(([id, rows]) => {
    const link = links.get(id);
    const current = data.followProgress?.sourceId === id ? data.followProgress : null;
    const heading = `${timeTag(rows[0].startedAt, zone)} · ${escape(link?.postId || 'Link đang kiểm tra')}`;
    const live = current && Number.isInteger(current.noInvitePeople) ?
      `<p class="timeline-note">Đã đọc ${number(current.scannedPeople)}/${number(current.minimumScanDepth)} người · ${number(current.noInvitePeople)} người liên tiếp không có nút Invite</p>` :
      current && Number.isInteger(current.zeroInviteStreak) ?
      `<p class="timeline-note">${number(current.zeroInviteStreak)}/${number(current.streakLimit)} lượt cuộn liên tiếp không mời được ai</p>` : '';
    return details(attempt.id + ':' + id, sections, heading,
      `<p class="timeline-note">${facebookLink(link?.url, link?.url ? 'Mở bài Facebook' : '')}</p>` + live + eventsList(rows, zone));
  });
  const evidence = (attempt.evidence || []).map(evidenceLink).filter(Boolean);
  return eventsList(events.filter(event => !event.sourceId), zone) + sources.join('') +
    (evidence.length ? `<div class="timeline-evidence">${evidence.join('')}</div>` : '');
}

export function renderTimeline(task, data, sections, zone, facebookLink) {
  data ||= task.timeline;
  const older = new Map();
  for (const event of task.activityLog || []) {
    if (!older.has(event.attempt)) older.set(event.attempt, []);
    older.get(event.attempt).push({startedAt:event.at, label:event.text, status:'recorded'});
  }
  const attempts = data?.attempts || [...older].map(([number, events]) => ({id:`${task.id}:old:${number}`, number, events:events.reverse()}));
  const rows = attempts.map((attempt, i) => {
    const title = attempt.retryNumber ? `Thử lại lần ${attempt.retryNumber}` : `Lượt ${attempt.number}`;
    return details(attempt.id, sections, title +
      (attempt.startedAt ? ` <span>${timeTag(attempt.startedAt, zone)} → ${timeTag(attempt.finishedAt, zone)}</span>` : ''),
      attemptBody(attempt, data || {}, sections, zone, facebookLink), i === 0);
  });
  const coverage = data?.coverage || {};
  const totals = [['runLinks','link đã mở'], ['remainingLinks','link chưa kiểm tra'], ['unreadLinks','link chưa kiểm hết']]
    .filter(([key]) => Number.isInteger(coverage[key])).map(([key, label]) => `${number(coverage[key])} ${label}`);
  if (task.ignoreWallPosts) totals.unshift('Chỉ bài Group');
  if (coverage.refreshComplete === false && rows.length) totals.push('Cập nhật kho link chưa đủ');
  const retry = task.executionState === 'pending' && task.recovery?.dueAt && task.recovery?.failedAt
    ? `<p class="timeline-note">Kiểm tra tiếp lúc ${timeTag(task.recovery.dueAt, zone)}</p>` : '';
  return retry + (totals.length ? `<p class="timeline-note">${totals.map(escape).join(' · ')}</p>` : '') +
    (rows.join('') || `<p class="timeline-note">${task.attempts ? 'Chưa có nhật ký từng bước cho lượt cũ.' : 'Công việc chưa bắt đầu.'}</p>`) +
    followRows(data?.followLinks || task.followLinks || [], task, sections, facebookLink, zone);
}
