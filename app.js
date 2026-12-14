import {businessText,inviteScans,sharedQuotaReached,activeTasksFor,tasksFor,filtered,isGroupInvite,taskRoleId,reportResult,REPORT_RESULTS,LABELS as labels,scheduleDays,inviteProgress,surfaceInviteTotals,ZAZZLE_STATES,zazzlePeriod,SALE_STATES,zazzleSales} from './model.js?v=24';
import {createShortlinksReport} from './shortlinks.js?v=1';
import {renderFlow,renderTimeline,timeTag} from './task-timeline.js?v=6';
const $=id=>document.getElementById(id), escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let report=null,config=null,busy=false,fetchFailed=false,onlyV2=false;
const reportFilters = ['role','group','action','task-status'];
let scheduleByDate = new Map(), selectedEmployee = null;
const expandedTasks = new Set(), openedSections = new Map(), timelines = new Map();
const taskTypes = {group_post:'Đăng bài group', wall_post:'Đăng wall', story:'Đăng story',
  invite_follow:'Invite to follow · Tất cả', follow_suite:'Invite to follow · Suite',
  follow_log:'Invite to follow · Log', follow_links:'Invite to follow · Links', invite_group:'Invite to group', sale_seed:'Bình luận seeding', browse_feed:'Lướt bảng tin', other:'Khác'};
const shortlinks = createShortlinksReport(() => report?.shortlinks, () => $('timezone').value);
let zazzleView = location.hash === '#zazzle-check-sale' ? 'sales' : 'overview', salesPage = 1;
try { const saved=localStorage.getItem('socialrun-report-timezone');$('timezone').value=['Asia/Ho_Chi_Minh','America/Halifax'].includes(saved)?saved:'Asia/Ho_Chi_Minh'; } catch {}
const zone=()=>$('timezone').value, fmt=(at,options={})=>at?new Intl.DateTimeFormat('vi-VN',{timeZone:zone(),...options}).format(new Date(at)):'—';
const full=at=>fmt(at,{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const n=value=>Number(value||0).toLocaleString('vi-VN');
const empty=message=>`<div class="empty">${escape(message)}</div>`;
function setOptions(el,items,defaultLabel) {
  const previous=el.value;
  el.innerHTML=(defaultLabel?`<option value="">${escape(defaultLabel)}</option>`:'')+items.map(([value,label])=>`<option value="${escape(value)}">${escape(label)}</option>`).join('');
  if([...el.options].some(o=>o.value===previous)) el.value=previous;
}
function syncStatus() {
  if(!report)return;
  const age=Math.max(0,(Date.now()-new Date(report.generatedAt).getTime())/1000),stale=age>(report.staleAfterSeconds||900)||report.sourceOnline===false,el=$('sync');
  el.className=`sync ${stale||fetchFailed?'stale':'live'}`;
  el.innerHTML=`<span class="sync-dot"></span><span>${report.sourceOnline===false?'SocialRun đang tắt; giữ kết quả gần nhất':stale?'Đã lâu chưa có bản cập nhật':fetchFailed?'Đang giữ bản cập nhật gần nhất':'Đã đồng bộ'} · ${escape(full(report.generatedAt))}${age>60?` · ${n(Math.floor(age/60))} phút trước`:''}</span>`;
  $('snapshot-time').textContent=`Bản cập nhật ${full(report.generatedAt)}`;
}
function metric(label,value,hint,extra='') {return `<div class="metric ${extra}"><div class="metric-label">${label}</div><div class="metric-number">${value}</div><div class="metric-hint">${hint}</div></div>`;}
function facebookLink(url, label) {
  if (!/^https:\/\/www\.facebook\.com\//.test(url || '')) return escape(label);
  return '<a target="_blank" rel="noopener noreferrer" href="' + escape(url) + '">' + escape(label) + '</a>';
}

function taskHeading(task) {
  return isGroupInvite(task.action) && task.group ? task.label + ' → ' + task.group : task.label;
}

function actualTimes(task) {
  const start = timeTag(task.actualStartedAt, zone());
  const finish = timeTag(task.actualFinishedAt, zone());
  const previous = finish !== '—' && ['pending','running','partial','failed','unverified','stopped'].includes(task.executionState || task.state);
  if (start === '—' && finish === '—') return '';
  return `<div class="task-time">${previous ? 'Lượt gần nhất · ' : ''}${start} → ${finish}</div>`;
}

function currentDay() {
  const dates = scheduleByDate.get($('day').value);
  return dates?.[$('schedule-version').value] ?? dates?.v2 ?? dates?.v1;
}

function currentTasks() { return tasksFor(currentDay()); }

function renderStaff(day) {
  const employees = [...new Map((day?.employees ?? []).map(item => [item.employeeId, item.employee])).entries()];
  const list = [['', 'Cả ngày'], ...employees];
  const active = new Set(currentTasks().filter(task => task.executionState === 'running').map(task => task.employeeId));
  if (!list.some(([id]) => id === selectedEmployee)) {
    selectedEmployee = '';
  }
  const nav = $('report-staff');
  const focused = nav.contains(document.activeElement) ? document.activeElement.dataset.employee : null;
  nav.innerHTML = list.map(([id, name]) => `<button type="button" data-employee="${escape(id)}" aria-pressed="${id === selectedEmployee}"${
    active.has(id) ? ' data-running="true"' : ''}>${escape(name)}</button>`).join('');
  if (focused !== null) Array.from(nav.children).find(button => button.dataset.employee === focused)?.focus({preventScroll:true});
  $('task-list-title').textContent = list.find(([id]) => id === selectedEmployee)?.[1] ?? 'Cả ngày';
}

function scheduledTimes(task) {
  if (!task.scheduledAt) return '<div class="task-time">Chưa đặt giờ</div>';
  const primary = zone();
  const other = primary === 'Asia/Ho_Chi_Minh' ? 'America/Halifax' : 'Asia/Ho_Chi_Minh';
  const name = value => value === 'Asia/Ho_Chi_Minh' ? 'Việt Nam' : 'Halifax';
  return `<div class="report-clock"><span>${name(primary)}</span> ${timeTag(task.scheduledAt, primary)}</div>` +
    `<div class="report-clock secondary-clock"><span>${name(other)}</span> ${timeTag(task.scheduledAt, other)}</div>`;
}

function scheduleBadge(task) {
  if (task.version !== 2) return REPORT_RESULTS[reportResult(task)];
  const state = task.executionState || task.state;
  if (task.scheduleEnded) return {label:'Đã dừng theo giờ kết thúc',tone:'warm'};
  if (task.waiting) return {label:'Đang chờ khôi phục',tone:'warm'};
  if (task.queueState === 'paused') return {label:'Tạm dừng',tone:'warm'};
  if (task.action === 'invite_follow' && task.receipt?.confirmed && task.receipt.kind === 'invitation') {
    if (sharedQuotaReached(task)) return {label:'Đủ chỉ tiêu Links trong ngày',tone:'good'};
    if (task.receipt.queueExhausted && task.receipt.shortfall > 0) return {label:'Hết nguồn có thể xử lý',tone:'warm'};
    if (task.receipt.verified >= task.receipt.requested) return {label:'Đủ chỉ tiêu',tone:'good'};
  }
  if (state === 'pending') {
    if (task.queueState === 'paused') return {label:'Tạm dừng', tone:'warm'};
    if (task.queueState === 'armed') return {label:task.metaSchedule ? 'Chờ gửi sang Meta' : 'Đã bật', tone:''};
    return {label:'Chưa bật', tone:''};
  }
  if (state === 'running') return {label:task.metaSchedule ? 'Đang đặt lịch trên Meta' : 'Đang chạy', tone:'running'};
  if (state === 'unverified') return {label:task.metaSchedule ? 'Cần đối chiếu Meta' : labels.unverified, tone:'warm'};
  if (state === 'failed' && task.metaSchedule) return {label:'Chưa đặt được lịch', tone:'bad'};
  return {label:labels[state] ?? 'Cần kiểm tra', tone:REPORT_RESULTS[reportResult(task)]?.tone ?? ''};
}

function saveSections(root) {
  for (const element of root.querySelectorAll('details[data-section]')) openedSections.set(element.dataset.section, element.open);
}

function renderDetail(task) {
  const info = timelines.get(task.id);
  if (!config?.taskTimelineUrl || info?.data || task.timeline) return renderTimeline(task, info?.data, openedSections, zone(), facebookLink);
  return info?.error ? `<p class="timeline-note">Chưa tải được nhật ký task. <button class="text-button" type="button" data-retry-timeline="${escape(task.id)}">Thử lại</button></p>`
    : '<p class="timeline-note" role="status">Đang tải các bước…</p>';
}

async function loadTimeline(task, force = false) {
  const revision = [task.attempts, task.updatedAt, task.executionState, task.actualFinishedAt].join('|');
  const old = timelines.get(task.id);
  if (!config?.taskTimelineUrl || old?.loading || (!force && old?.revision === revision)) return;
  const entry = {revision, loading:true, data:old?.data};
  timelines.set(task.id, entry);
  try {
    const endpoint = new URL(config.taskTimelineUrl + encodeURIComponent(task.id) + '/timeline', location.href);
    const result = await fetch(endpoint, {cache:'no-store', credentials:'omit', signal:AbortSignal.timeout(20000)});
    if (!result.ok) throw Error();
    entry.data = await result.json();
  } catch { entry.error = true; }
  finally { entry.loading = false; }
  const flow = $('flow-' + task.id);
  if (flow) flow.innerHTML = renderTaskFlow(task);
  const root = $('detail-' + task.id);
  if (root && expandedTasks.has(task.id)) {
    saveSections(root);
    root.innerHTML = renderDetail(task);
  }
}

function renderTaskFlow(task) {
  const loaded = timelines.get(task.id);
  const flow = renderFlow(task, loaded?.data);
  if (flow) return flow;
  if (loaded?.error) {
    return `<button class="text-button" type="button" data-retry-timeline="${escape(task.id)}">Tải lại các bước</button>`;
  }
  if (task.attempts && !task.timeline && config?.taskTimelineUrl && !loaded?.data) {
    return '<span class="timeline-note">Đang tải các bước…</span>';
  }
  return task.attempts ? '<span class="timeline-note">Chưa có nhật ký từng bước.</span>' : '—';
}

const flowObserver = new IntersectionObserver(entries => {
  const tasks = currentTasks();
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    flowObserver.unobserve(entry.target);
    const task = tasks.find(item => item.id === entry.target.dataset.id);
    if (task) void loadTimeline(task);
  }
}, {rootMargin:'160px'});

function scanTable(raw, {links=false, suite=false, planned=null, label='' }={}) {
  const rows = inviteScans(raw);
  if (!rows.length) return '<div class="scan-note">Chưa lưu chi tiết từng lần.</div>';
  const refreshed = rows.filter(row => row.number > (links ? 1 : 0));
  const added = refreshed.reduce((sum,row)=>sum + (row.count ?? 0), 0);
  const zero = refreshed.filter(row=>!row.status && row.count===0).length;
  const done = refreshed.filter(row=>!row.status || row.state === 'missing').length;
  const pending = refreshed.some(row=>row.state === 'pending' || row.state === 'reading');
  const incomplete = refreshed.some(row=>row.state === 'missing');
  const positive = refreshed.filter(row=>row.count > 0).length;
  const summary = links ? 'Kết quả từng vòng' : 'Lần đầu và từng lần làm mới';
  const completion = Number.isInteger(planned) && planned >= refreshed.length && !links
    ? ' · Đã xong ' + n(done) + '/' + n(planned) + ' lần làm mới' : '';
  const extra = refreshed.length ? (incomplete ? ' · Thiếu số từng lần' : pending && !added ? ' · Đang kiểm tra' :
    ' · ' + (pending ? 'Đã ghi nhận thêm ' : 'Thêm ') + n(added) + (positive ? ' trong ' + n(positive) + (links ? ' vòng' : ' lần') : '')) +
    (zero ? ' · ' + n(zero) + (links ? ' vòng thêm 0' : ' lần thêm 0') : '') : '';
  const remaining = !links && planned > refreshed.length ? '<div class="scan-note">Chưa quét ' + n(planned - refreshed.length) + ' lần làm mới.</div>' : '';
  const body = rows.map(row => {
    const name = links ? 'Vòng ' + n(row.number) : row.number ? 'Làm mới ' + n(row.number) : 'Lần đầu';
    const count = row.count === null ? '—' : (row.count ? '+' : '') + n(row.count);
    const when = row.startedAt && Number.isFinite(Date.parse(row.startedAt)) ? full(row.startedAt) : '';
    const channels = suite && Number.isInteger(row.comments) && Number.isInteger(row.reactions) && row.count !== null
      ? '<small>' + n(row.reactions) + ' cảm xúc · ' + n(row.comments) + ' bình luận</small>' : '';
    const coverage = links ? '<small>' + n(row.visited) + '/' + n(row.size) + ' bài' +
      (row.excluded ? ' · Loại ' + n(row.excluded) + ' bài kẹt' : row.stalled ? ' · Kẹt ' + n(row.stalled) + ' bài' : '') + '</small>' : '';
    const status = row.status ? '<small>' + escape(row.status) + '</small>' : '';
    return '<tr><th scope="row">' + name + '<small>' + escape(when) + '</small>' + coverage +
      '</th><td>' + count + status + channels + '</td><td>' + (row.total === null || (row.count === null && !row.total) ? '—' : n(row.total)) + '</td></tr>';
  }).join('');
  return '<details class="scan-list" data-section="' + escape(label) + '"' + (openedSections.get(label) ? ' open' : '') + '><summary>' + summary + completion + extra +
    '</summary><table><thead><tr><th>Lượt</th><th>' + (links ? 'Mời thêm' : 'Bấm gửi thêm') + '</th><th>Lũy kế</th></tr></thead><tbody>' + body + '</tbody></table>' + remaining + '</details>';
}

function resultDetails(task) {
  const parts = [], tables = [];
  if (task.scheduleEndAt) parts.push('Giờ kết thúc ' + full(task.scheduleEndAt));
  if (task.scheduleStoppedAt) parts.push('Đã dừng lúc ' + full(task.scheduleStoppedAt));
  const progress = inviteProgress(task);
  if (progress) {
    const count = task.action === 'invite_follow' ? progress.verified : progress.invited;
    parts.push(n(count) + '/' + n(progress.requested) + ' lời mời');
    if (progress.requested > count && !sharedQuotaReached(task)) parts.push('Còn thiếu ' + n(progress.requested - count));
    if (progress.unresolved > 0) parts.push(n(progress.unresolved) + ' lời mời đang xác minh');
    if (task.action === 'invite_follow') {
      const shared = progress.sharedQuota || task.receipt?.sharedQuota;
      if (shared) {
        if (sharedQuotaReached(task) && shared.confirmed > count) {
          parts.push('Các ca khác đã mời ' + n(shared.confirmed - count));
        }
        parts.push('Tổng Links trong ngày của ' + (task.roleKind === 'page' ? 'Page' : 'tài khoản') + ' này ' + n(shared.confirmed) + '/' + n(shared.limit));
        if (shared.pending && !sharedQuotaReached(task)) parts.push('Đang giữ ' + n(shared.pending) + ' lượt chờ xác nhận');
      }
      if (progress.excludedLinks) parts.push('Đã loại ' + n(progress.excludedLinks) + ' bài vì kẹt 5 vòng');
      if (progress.deferredProfiles) parts.push('Giữ riêng ' + n(progress.deferredProfiles) + ' hồ sơ chưa phân biệt được với người đang chờ xác nhận');
      if (progress.pendingLinks) parts.push(n(progress.pendingLinks) + ' bài chờ duyệt');
      if (progress.rounds?.length) {
        const last = progress.rounds.at(-1);
        if (last.state === 'reading') parts.push('Vòng ' + n(last.number) + ' · Đã xử lý ' + n(last.visited) + '/' + n(last.size) + ' bài');
        tables.push(scanTable(progress.rounds,{links:true,label:task.id+'-links'}));
      } else if (count > 0 || task.receipt?.queueExhausted) parts.push('Chưa lưu chi tiết từng vòng');
    }
  }
  for (const [label, result] of [['Suite', task.suiteInvites], ['Log', task.logInvites]]) {
    if (!Number.isInteger(result?.verified)) continue;
    const suite = label === 'Suite';
    parts.push(label + ' · Đã bấm gửi cho ' + n(result.verified) + ' người');
    if (suite) parts.push('Cảm xúc ' + n(result.reactions) + ' · Bình luận ' + n(result.comments));
    if (result.unknownBatches > 0) parts.push(n(result.unknownBatches) + ' lô chưa rõ kết quả');
    if (result.unverifiedSelected > 0) parts.push(n(result.unverifiedSelected) + ' lời mời đang chờ xác nhận');
    if (result.refreshes) parts.push('Đã làm mới ' + n(result.refreshes) + ' lần');
    tables.push(scanTable(result.scans,{suite,planned:result.plannedRefreshes,label:task.id+'-'+label}));
  }
  const link = task.receipt?.url ? facebookLink(task.receipt.url, 'Mở bài') : '';
  return [parts.map(escape).join(' · '), link].filter(Boolean).join(' · ') + tables.join('');
}

function renderLog(tasks) {
  const status = $('task-status').value;
  const scoped = selectedEmployee ? tasks.filter(task => task.employeeId === selectedEmployee) : tasks;
  const filters = {role:$('role').value, group:$('group').value, action:$('action').value,
    ...(status.startsWith('queue:') ? {timelineStatus:status.slice(6)} : {result:status})};
  const rows = filtered(scoped, filters);
  $('clear').hidden = !Object.values(filters).some(Boolean);
  const taskCount = rows.length === scoped.length ? n(rows.length) : n(rows.length) + '/' + n(scoped.length);
  const totals = surfaceInviteTotals(rows);
  const links = rows.filter(t=>t.action==='invite_follow' && !['log','suite'].includes(t.followMode));
  const metrics = [];
  if (links.length) {
    const count = links.reduce((sum,t)=>sum + (inviteProgress(t)?.verified || 0), 0);
    const goal = links.reduce((sum,t)=>sum + (t.quantity || 0), 0);
    const states = new Map();
    for (const task of links) {
      const label = scheduleBadge(task)?.label || 'Chưa xác nhận';
      states.set(label,(states.get(label) || 0) + 1);
    }
    const breakdown = [...states].map(([label,total])=>n(total)+' ca '+label.toLocaleLowerCase('vi')).join(' · ');
    metrics.push('<div class="links-total"><span>Links · Đã mời / chỉ tiêu</span><strong>' + n(count) +
      ' <small>/ ' + n(goal) + '</small></strong><span>' + escape(breakdown) + '</span></div>');
  }
  for (const label of ['Log','Suite']) {
    if (!(label in totals)) continue;
    const surfaces = rows.map(t=>t[label.toLowerCase()+'Invites']).filter(Boolean);
    const scans = surfaces.flatMap(result=>result.scans ?? []);
    const known = surfaces.every(result=>result.scans?.length) && scans.every(s=>s.state === 'done');
    const first = scans.filter(s=>s.number === 0).reduce((sum,s)=>sum+s.verified,0);
    const hint = known ? 'Lần đầu ' + n(first) + ' · Làm mới +' + n(totals[label] - first)
      : scans.some(s=>['reading','pending'].includes(s.state)) ? 'Đang cập nhật kết quả' : 'Thiếu chi tiết từng lần';
    metrics.push('<div><span>' + label + ' · Đã bấm gửi' + '</span><strong>' +
      n(totals[label]) + '</strong><span>' + hint + '</span></div>');
  }
  $('log-count').textContent = taskCount + ' công việc';
  $('invite-summary').hidden = !metrics.length;
  $('invite-summary').innerHTML = metrics.join('');
  saveSections($('log'));
  flowObserver.disconnect();
  if (!rows.length) {
    $('log').innerHTML = empty(tasks.length ? 'Không có công việc khớp bộ lọc.' : 'Ngày này chưa có công việc.');
    return;
  }

  const focused = document.activeElement?.dataset?.expandTask;
  const body = rows.map(task => {
    const isOpen = expandedTasks.has(task.id);
    const id = escape(task.id);
    const result = scheduleBadge(task);
    const detail = resultDetails(task);
    const expand = task.attempts
      ? `<button class="text-button task-more" type="button" data-expand-task="${id}" aria-expanded="${isOpen}" aria-controls="detail-${id}">
          ${isOpen ? 'Thu gọn' : 'Chi tiết'} ${n(task.attempts)} phiên</button>` : '';
    let reason = '';
    if (task.waiting || ['bad','warm'].includes(result?.tone) || task.state === 'failed' || task.errorMessage) {
      const message = businessText(task.errorMessage || (task.errorCode ? task.errorCode : ''));
      if (message && !task.scheduleEnded) reason = '<div class="scan-note">' + escape(message) + '</div>';
      if (task.nextCheckAt) {
        const delayed = Date.parse(report.generatedAt) - Date.parse(task.nextCheckAt) > 120000;
        reason += delayed ? '<div>Chậm khôi phục. Lần kiểm tra đã hẹn lúc ' + timeTag(task.nextCheckAt, zone()) + '</div>'
          : '<div>Kiểm tra tiếp lúc ' + timeTag(task.nextCheckAt, zone()) + '</div>';
      }
    }
    const role = task.role || task.employee;
    return `<tr data-id="${id}"><td class="task-clock-cell">${scheduledTimes(task)}</td>
      <th scope="row" class="task-name"><strong>${escape(taskHeading(task))}</strong>
      ${!selectedEmployee ? `<div>${escape(task.employee)}</div>` : ''}${actualTimes(task)}
      ${task.attempts ? `<div class="task-flow-cell" id="flow-${id}">${renderTaskFlow(task)}</div>${expand}` : ''}</th>
      <td class="task-target"><strong>${escape(role)}</strong>${task.group ? `<div>${escape(task.group)}</div>` : ''}</td>
      <td class="task-result">${result ? `<span class="badge ${escape(result.tone)}">${escape(result.label)}</span>` : '—'}
      ${detail ? `<div>${detail}</div>` : ''}${reason}</td></tr>
      ${task.attempts ? `<tr class="task-detail-row"${isOpen ? '' : ' hidden'}><td id="detail-${id}" colspan="4">${isOpen ? renderDetail(task) : ''}</td></tr>` : ''}`;
  });
  $('log').innerHTML = '<table class="task-results schedule-report-table"><thead><tr><th scope="col">Giờ bắt đầu</th><th scope="col">Công việc</th><th scope="col">Page / Group</th><th scope="col">Trạng thái</th>' +
    '</tr></thead><tbody>' + body.join('') + '</tbody></table>';
  const records = [...$('log').querySelectorAll('tr[data-id]')];
  if (focused) [...$('log').querySelectorAll('[data-expand-task]')].find(button => button.dataset.expandTask === focused)?.focus({preventScroll:true});
  if (config?.taskTimelineUrl) {
    rows.forEach((task, index) => {
      if (task.attempts && !task.timeline) flowObserver.observe(records[index]);
      if (expandedTasks.has(task.id)) void loadTimeline(task);
    });
  }
}

$('report-staff').addEventListener('click', event => {
  const choice = event.target.closest('[data-employee]');
  if (!choice) return;
  selectedEmployee = choice.dataset.employee;
  for (const id of reportFilters) $(id).value = '';
  renderStaff(currentDay());
  renderLog(currentTasks());
});

$('log').addEventListener('click', event => {
  const expand = event.target.closest('[data-expand-task]');
  const retry = event.target.closest('[data-retry-timeline]');
  if (expand) {
    const id = expand.dataset.expandTask;
    if (expandedTasks.has(id)) expandedTasks.delete(id); else expandedTasks.add(id);
    renderLog(currentTasks());
  } else if (retry) {
    const task = currentTasks().find(item => item.id === retry.dataset.retryTimeline);
    if (task) void loadTimeline(task, true);
  }
});
const reportDate = day => day.split('-').reverse().join('/');
const sourceWindow = (first, last) => (first && first !== last ? full(first) + ' – ' : '') + full(last);
const reportCurrency = (cents, currency) => new Intl.NumberFormat('vi-VN', {style:'currency', currency}).format(cents / 100);
function publicAmounts(amounts, covered, unknown = 0) {
  return escape(amounts.length ? amounts.map(row => reportCurrency(row.cents, row.currency)).join(' · ') :
    covered && !unknown ? reportCurrency(0, 'USD') : 'Chưa đủ dữ liệu');
}
function renderZazzleSchedule(data) {
  const {schedule, request} = data ?? {};
  const link = $('zazzle-control-link');
  const repo = config?.repository;
  if (repo && /^[\w.-]+\/[\w.-]+$/.test(repo)) {
    link.href = 'https://github.com/' + repo + '/actions/workflows/zazzle-daily.yml';
    link.hidden = $('zazzle-control-help').hidden = false;
  }
  if (schedule) {
    const text = schedule.enabled && schedule.source === 'worker'
      ? `Tự chạy lúc ${schedule.time} hằng ngày · ${schedule.timezone}${schedule.next ? ' · Tiếp theo ' + schedule.next : ''}`
      : 'Lịch Daily Report tự động đang tắt.';
    $('zazzle-schedule').textContent = text;
  } else {
    $('zazzle-schedule').textContent = 'Đang chờ đồng bộ lịch Daily Report.';
  }
  $('zazzle-request').hidden = !request;
  if (request) {
    const outcomes = {
      applied: request.operation === 'enable-daily' ? 'Đã lưu lịch Daily Report' : 'Đã xác nhận tắt lịch Daily Report',
      queued: ZAZZLE_STATES[request.workerState] || 'Đã đưa Daily Report vào hàng đợi',
      no_accounts: 'Chưa có nick đang hoạt động đã lưu cookie',
      superseded: 'Đã có cài đặt lịch mới hơn',
    };
    $('zazzle-request').textContent = `${outcomes[request.state] || 'Đã nhận lệnh'} · ${full(request.at)}`;
  }
}

function renderZazzleToday(today) {
  if (!today) return '';
  const {day, coverage, sale} = today;
  const title = 'Hôm nay ' + reportDate(day);
  const value = sale.count ? publicAmounts(sale.total, false, sale.unknown_amounts) :
    coverage.observed ? '0 dòng royalty ghi nhận' : 'Chưa có CSV';
  const stamp = coverage.newest_checked_at ? 'CSV tạm tính · ' + sourceWindow(coverage.oldest_checked_at, coverage.newest_checked_at) : 'Chờ worker lấy Earnings History';
  return `<section class="section"><div class="section-heading"><h2>${escape(title)}</h2></div><div class="summary">` +
    metric('Earnings hôm nay', value, escape(stamp) + ` · ${n(coverage.observed)}/${n(coverage.accounts)} nick`) + '</div></section>';
}

function publicComparison(period) {
  if (!period.previous || period.unknown || period.previous.unknown_amounts) return '';
  const delta = new Map(period.total.map(row => [row.currency, row.cents]));
  for (const row of period.previous.total) delta.set(row.currency, (delta.get(row.currency) ?? 0) - row.cents);
  const difference = [...delta].map(([currency, cents]) => (cents > 0 ? '+' : '') + reportCurrency(cents, currency));
  return difference.length ? '<p class="section-note">' + escape('So với ' + reportDate(period.previous.end) + ' · ' + difference.join(' · ')) + '</p>' : '';
}

function renderZazzlePeriod(data, filters) {
  if (!data) return empty('Đang chờ dữ liệu Zazzle từ SocialRun.');
  if (data.amountsEnabled !== true) return empty('Xuất số liệu tổng hợp Zazzle đang tắt trong Cài đặt SocialRun.');
  if (!data.period) return empty('Chưa có ngày với dữ liệu earnings đầy đủ. Chạy Daily Report để đồng bộ CSV.');
  const period = zazzlePeriod(data.period, filters);
  const today = renderZazzleToday(data.period.today);
  if (!period) return today + empty(filters.start || filters.end ? 'Khoảng đã chọn chưa có dữ liệu.' : 'Chưa có ngày đã chốt.');
  const dates = period.start === period.end ? reportDate(period.end) : `${reportDate(period.start)} – ${reportDate(period.end)}`;
  const sales = period.days.map(row => `<tr><th scope="row">${escape(reportDate(row.day))}</th>` +
    (period.ranged ? `<td>${n(row.count)}</td>` : '') +
    `<td>${publicAmounts(row.pending, row.covered !== false, row.unknown_amounts)}</td>` +
    (period.ranged ? `<td>${publicAmounts(row.cleared, row.covered !== false, row.unknown_amounts)}</td>` : '') +
    (data.period.coverage ? `<td>${row.covered ? 'Đã chốt' : 'Chưa đủ dữ liệu'}</td>` : '') + '</tr>').join('');
  const paid = period.payments.map(row => `<tr><th scope="row">${escape(row.month.slice(5) + '/' + row.month.slice(0, 4))}</th>` +
    `<td>${row.count || row.complete !== false ? n(row.count) : '—'}</td><td>${row.amounts ? publicAmounts(row.amounts, row.complete) : escape(reportCurrency(row.cents, 'USD'))}</td>` +
    (data.period.coverage ? `<td>${row.complete ? 'Đã kiểm tra đủ' : 'Chờ kiểm tra đủ'}</td>` : '') + '</tr>').join('');
  return today + `<section class="section"><div class="section-heading"><h2>${period.ranged ? 'Earnings theo khoảng ngày' : 'Earnings ngày chốt gần nhất'}</h2>` +
    `<span class="section-note">${escape(dates)} · ${period.complete || period.sales ? n(period.sales) + ' dòng royalty' : 'Chưa đủ dữ liệu'}</span></div>` +
    (period.adjusted ? '<p class="section-note">Khoảng hiển thị đã được giới hạn theo ngày có thể báo cáo.</p>' : '') +
    (!period.complete ? '<p class="section-note">Số liệu của khoảng này còn tạm tính.</p>' : '') +
    (period.unknown ? `<p class="section-note">${n(period.unknown)} giao dịch thiếu số tiền.</p>` : '') +
    '<div class="summary zazzle-figures">' + [['total','Tổng earnings · CSV'],['pending','Pending · CSV'],['cleared','Cleared · CSV']].map(([key,label]) =>
      metric(label, publicAmounts(period[key], period.complete, period.unknown), '')).join('') +
      metric('Balance · Earnings Summary', period.balance?.covered ? publicAmounts(period.balance.amounts, true, 0) : '—',
        period.balance?.newest_checked_at ? `${n(period.balance.covered)}/${n(period.balance.accounts)} tài khoản · ${escape(sourceWindow(period.balance.oldest_checked_at, period.balance.newest_checked_at))}` : 'Chưa có Summary trong phạm vi báo cáo') +
      '</div>' + publicComparison(period) + '</section>' +
    `<section class="section"><div class="section-heading"><h2>${period.ranged ? 'Earnings từng ngày' : 'Pending 3 ngày liền trước'}</h2></div>` +
    (sales ? `<div class="report-table"><table><thead><tr><th>Ngày</th>${period.ranged ? '<th>Giao dịch</th>' : ''}<th>Pending</th>` +
      `${period.ranged ? '<th>Cleared</th>' : ''}${data.period.coverage ? '<th>Độ đầy đủ</th>' : ''}</tr></thead><tbody>${sales}</tbody></table></div>` :
      empty(period.complete ? 'Khoảng này không có dòng royalty.' : 'Chưa ghi nhận royalty từ dữ liệu đã lấy.')) +
    `</section><section class="section"><div class="section-heading"><h2>${period.ranged ? 'Payout trong khoảng ngày' : 'Payout 3 tháng gần nhất'}</h2>` +
    (data.period.coverage ? '<span class="section-note">Payment History · Đã trả</span>' : '') + '</div>' +
    (period.last_payment_day?.amounts ? `<p class="section-note">Payout gần nhất ngày ${escape(reportDate(period.last_payment_day.day))} · ${publicAmounts(period.last_payment_day.amounts, true)}</p>` : '') +
    '<div class="report-table"><table><thead><tr><th>Tháng</th><th>Khoản đã trả</th><th>Số tiền</th>' +
    (data.period.coverage ? '<th>Độ đầy đủ</th>' : '') + '</tr></thead><tbody>' +
    paid + '</tbody></table></div></section>';
}

function renderPublicSales(data, filters) {
  if (!data) return empty('Đang chờ dữ liệu Zazzle từ SocialRun.');
  if (data.amountsEnabled !== true) return empty('Xuất số liệu tổng hợp Zazzle đang tắt trong Cài đặt SocialRun.');
  if (!data.period) return empty('Chưa có CSV Earning History.');
  const result = zazzleSales(data.period, filters);
  if (!result) return empty('Bản dữ liệu này chưa có chi tiết sản phẩm.');
  const {rows, from, to, complete} = result;
  const pageSize = 100, pages = Math.max(1, Math.ceil(rows.length / pageSize));
  salesPage = Math.min(pages, Math.max(1, salesPage));
  $('zazzle-sales-pager').hidden = pages <= 1;
  $('zazzle-page').textContent = `${salesPage}/${pages}`;
  $('zazzle-prev').disabled = salesPage === 1;
  $('zazzle-next').disabled = salesPage === pages;
  const dates = reportDate(from) + (from === to ? '' : ' – ' + reportDate(to));
  const total = rows.reduce((sum, row) => sum + row[3], 0);
  const table = rows.slice((salesPage - 1) * pageSize, salesPage * pageSize).map(([day, pid, status, count, amounts, unknown]) =>
    `<tr><td>${escape(reportDate(day))}</td><th scope="row">${escape(pid || '—')}</th><td>${escape(SALE_STATES[status])}</td>` +
    `<td>${n(count)}</td><td>${publicAmounts(amounts, true, unknown)}${unknown ? `<small> · ${n(unknown)} dòng thiếu số tiền</small>` : ''}</td></tr>`).join('');
  return `<section class="section"><div class="section-heading"><h2>Check Sale</h2>` +
    `<span class="section-note">${escape(dates)} · ${n(total)} giao dịch</span></div>` +
    (!complete ? '<p class="section-note">CSV của khoảng này còn thiếu.</p>' : '') +
    (table ? `<div class="report-table" tabindex="0" aria-label="Bảng Check Sale"><table><thead><tr><th>Ngày sale</th><th>Product ID</th>` +
      `<th>Trạng thái</th><th>Số giao dịch</th><th>Royalty</th></tr></thead><tbody>${table}</tbody></table></div>` :
      empty('Chưa ghi nhận giao dịch khớp bộ lọc.')) + '</section>';
}

function renderZazzle() {
  const data = report?.zazzle;
  renderZazzleSchedule(data);
  const sales = zazzleView === 'sales';
  $('zazzle-sales-filters').hidden = !sales;
  $('zazzle-overview-tab').setAttribute('aria-pressed', String(!sales));
  $('zazzle-sales-tab').setAttribute('aria-pressed', String(sales));
  $('zazzle-sales-pager').hidden = true;
  const filters = {start: $('zazzle-start').value, end: $('zazzle-end').value, product: $('zazzle-product').value, status: $('zazzle-sale-status').value};
  const {start, end} = filters;
  const invalidRange = start && end && start > end;
  $('zazzle-clear').hidden = !(start || end || (sales && (filters.product || filters.status)));
  const coverage = $('zazzle-coverage');
  const closed = data?.period?.coverage ? data.period.latest_closed : data?.period?.end;
  coverage.hidden = !closed;
  if (closed) coverage.textContent = 'Ngày chốt gần nhất ' + reportDate(closed) + ' · ' + (data.schedule?.timezone ?? '');
  $('zazzle-filter-error').hidden = !invalidRange;
  $('zazzle-filter-error').textContent = invalidRange ? 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.' : '';
  $('zazzle-results').innerHTML = invalidRange ? '' : sales ? renderPublicSales(data, filters) : renderZazzlePeriod(data, filters);
}
function showTab(tab) {
  const zazzle = tab === 'zazzle';
  $('facebook-view').hidden = $('facebook-day-control').hidden = tab !== 'facebook';
  $('zazzle-view').hidden = !zazzle;
  $('shortlinks-view').hidden = tab !== 'shortlinks';
  document.querySelector('.view-only').hidden = zazzle;
  $('facebook-tab').setAttribute('aria-pressed', String(tab === 'facebook'));
  $('zazzle-tab').setAttribute('aria-pressed', String(zazzle));
  $('shortlinks-tab').setAttribute('aria-pressed', String(tab === 'shortlinks'));
  $('report-title').textContent = zazzle ? 'Báo cáo Zazzle' : tab === 'shortlinks' ? 'Traffic Shortlinks' : 'Lịch công việc';
  $('report-intro').hidden = tab === 'facebook';
  $('report-intro').textContent = zazzle ? 'Earnings, Pending và Payment theo ngày.' : tab === 'shortlinks'
    ? 'Lượt click, nguồn truy cập và traffic của từng link.' : 'Kết quả theo thứ tự trong lịch.';
  if (tab === 'shortlinks') shortlinks.render();
}
function render() {
  if(!report)return;
  const previous=$('day').value;
  scheduleByDate = scheduleDays(report);
  const dates = [...new Set([...scheduleByDate.keys(), ...Object.keys(report.liveLanes || {})])].sort().reverse();
  setOptions($('day'),dates.map(day=>[day,day.split('-').reverse().join('/')]));
  if (!dates.includes(previous) && dates.length) {
    const active = activeTasksFor(report, report.liveDay).find(task => dates.includes(task.day));
    $('day').value = scheduleByDate.get(report.liveDay)?.v2 ? report.liveDay : active?.day || dates.find(day => scheduleByDate.has(day)) || dates[0];
  }
  const available = scheduleByDate.get($('day').value);
  const versions = [['v2','Schedule V2'], ['v1','Lịch cũ']].filter(([id]) => available?.[id]);
  setOptions($('schedule-version'), versions);
  $('schedule-version-control').hidden = versions.length < 2;
  const dateIndex = $('day').selectedIndex;
  $('previous-day').disabled = dateIndex < 0 || dateIndex >= dates.length - 1;
  $('next-day').disabled = dateIndex <= 0;
  const day = currentDay(), tasks = tasksFor(day);
  renderStaff(day);
  const alphabetical = (left, right) => left[1].localeCompare(right[1], 'vi');
  const roleLabels = new Map(tasks.map(t => [taskRoleId(t), `${t.role || t.employee} · ${t.roleKind === 'page' ? 'Page' : 'Profile'}`]));
  setOptions($('role'), [...roleLabels.entries()].sort(alphabetical), 'Mọi Page / profile');
  setOptions($('action'), Object.entries(taskTypes), 'Mọi loại công việc');
  setOptions($('task-status'), [...Object.entries(REPORT_RESULTS).map(([id, state]) => [id, state.label]),
    ['queue:running','Đang chạy'], ['queue:queued','Chưa chạy'], ['queue:unverified','Cần đối chiếu'], ['queue:paused','Tạm dừng'], ['queue:stopped','Đã dừng']], 'Mọi trạng thái');
  const groupLabels = new Map(tasks.map(t=>[t.group||(t.action==='wall_post'?'Wall':t.action==='story'?'Story':t.label),t.groupContentMissing]));
  setOptions($('group'),[...groupLabels.keys()].sort().map(g=>[g,g+(groupLabels.get(g)?' · Chưa gán kho content':'')]),'Mọi nơi đăng');
  renderLog(tasks);renderZazzle();shortlinks.render();syncStatus();
}
async function loadInitialScheduleV2() {
  try {
    const url = new URL(config.scheduleV2Url, location.href);
    const response = await fetch(url, {cache:'no-store', credentials:'omit', signal:AbortSignal.timeout(5000)});
    if (!response.ok) return;
    const data = await response.json();
    if (report || data.schema !== 1 || !data.scheduleV2Days?.length || !Number.isFinite(Date.parse(data.generatedAt))) return;
    report = data;
    onlyV2 = true;
    render();
  } catch { /* The full report can still supply Schedule V2. */ }
}

async function refresh() {
  if(busy)return;busy=true;$('refresh').disabled=true;
  try {
    if(!config){const r=await fetch('./config.json',{cache:'no-store'});if(!r.ok)throw Error();config=await r.json();}
    if (!report && config.scheduleV2Url) void loadInitialScheduleV2();
    const url=new URL(config.dataUrl,location.href);url.searchParams.set('v',String(Math.floor(Date.now()/30000)));
    if (config.taskTimelineUrl) url.searchParams.set('compact','true');
    const response=await fetch(url,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20000)});if(!response.ok)throw Error();
    const data=await response.json();if(data.schema!==1||!Array.isArray(data.days)||!Number.isFinite(Date.parse(data.generatedAt)))throw Error();
    if (!data.liveLanes && url.origin === location.origin && url.pathname === '/api/reports/data') {
      const path = location.port === '5173' ? '/dist/schedule-live.json' : '/schedule-live.json';
      const mirror = await fetch(path, {cache:'no-store', signal:AbortSignal.timeout(5000)}).then(r => r.ok ? r.json() : null).catch(() => null);
      if (mirror && Date.now()-Date.parse(mirror.observedAt)<30000) {
        data.liveLanes=mirror.days;
        data.liveDay=mirror.liveDay;
      }
    }
    if(!report||onlyV2||new Date(data.generatedAt)>=new Date(report.generatedAt))report=data;
    onlyV2=false;
    fetchFailed=false;$('error').hidden=true;render();
  } catch {
    fetchFailed=true;$('error').textContent=report?'Chưa tải được bản mới. Trang vẫn giữ dữ liệu gần nhất và sẽ tự thử lại.':'Chưa tải được báo cáo. Trang sẽ tự thử lại.';$('error').hidden=false;
    if(report)syncStatus();else{$('sync').className='sync stale';$('sync').textContent='Chưa kết nối được dữ liệu report';$('log').innerHTML=empty('Đang đợi bản report đầu tiên.');}
  } finally {busy=false;$('refresh').disabled=false;}
}
$('refresh').addEventListener('click',refresh);
for(const tab of ['facebook','zazzle','shortlinks']) $(tab+'-tab').addEventListener('click',()=>{
  history.replaceState(null,'',tab==='shortlinks'?'#shortlinks':tab==='zazzle'?(zazzleView === 'sales' ? '#zazzle-check-sale' : '#zazzle'):location.pathname+location.search);
  showTab(tab);
});
for (const tab of ['overview', 'sales']) $('zazzle-' + tab + '-tab').addEventListener('click', () => {
  zazzleView = tab;
  history.replaceState(null, '', tab === 'sales' ? '#zazzle-check-sale' : '#zazzle');
  renderZazzle();
});
const zazzleFilters = ['zazzle-start','zazzle-end','zazzle-product','zazzle-sale-status'];
for(const id of zazzleFilters) $(id).addEventListener(id === 'zazzle-product' ? 'input' : 'change', () => { salesPage = 1; renderZazzle(); });
$('zazzle-clear').addEventListener('click', () => {
  for (const id of zazzleFilters) $(id).value = '';
  salesPage = 1;
  renderZazzle();
});
$('zazzle-prev').addEventListener('click', () => { salesPage--; renderZazzle(); });
$('zazzle-next').addEventListener('click', () => { salesPage++; renderZazzle(); });
function selectReportDay() {
  selectedEmployee = null;
  $('schedule-version').value = '';
  for (const id of reportFilters) $(id).value = '';
  render();
}
$('day').addEventListener('change', selectReportDay);
$('previous-day').addEventListener('click', () => { $('day').selectedIndex++; selectReportDay(); });
$('next-day').addEventListener('click', () => { $('day').selectedIndex--; selectReportDay(); });
$('schedule-version').addEventListener('change', () => {
  selectedEmployee = null;
  for (const id of reportFilters) $(id).value = '';
  render();
});
$('timezone').addEventListener('change',()=>{try{localStorage.setItem('socialrun-report-timezone',zone());}catch{}render();});
for(const id of reportFilters) $(id).addEventListener('change', () => renderLog(currentTasks()));
$('clear').addEventListener('click',()=>{for (const id of reportFilters) $(id).value=''; renderLog(currentTasks());});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
setInterval(()=>{if(!document.hidden)refresh();},30000);
setInterval(syncStatus,15000);
window.addEventListener('hashchange', () => {
  const tab = location.hash;
  if (tab === '#zazzle' || tab === '#zazzle-check-sale') {
    zazzleView = tab === '#zazzle' ? 'overview' : 'sales';
    showTab('zazzle');
    renderZazzle();
  } else showTab(tab === '#shortlinks' ? 'shortlinks' : 'facebook');
});
showTab(location.hash === '#shortlinks' ? 'shortlinks' : ['#zazzle','#zazzle-check-sale'].includes(location.hash)?'zazzle':'facebook');
refresh();
