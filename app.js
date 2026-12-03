import {activeTasksFor,tasksFor,filtered,isGroupInvite,taskLabel,taskRoleId,timelineStatus,TIMELINE_STATUSES,inviteProgress,ZAZZLE_STATES,zazzlePeriod,SALE_STATES,zazzleSales} from './model.js?v=15';
import {createShortlinksReport} from './shortlinks.js?v=1';
import {renderTimeline,timeTag} from './task-timeline.js?v=1';
const $=id=>document.getElementById(id), escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let report=null,config=null,busy=false,fetchFailed=false;
const reportFilters = ['employee','role','group','action','task-status'];
const expandedTasks = new Set(), openedSections = new Map(), timelines = new Map();
const taskTypes = {group_post:'Đăng bài group', wall_post:'Đăng wall', story:'Đăng story',
  invite_follow:'Invite to follow · Tất cả', follow_suite:'Invite to follow · Suite',
  follow_log:'Invite to follow · Log', follow_links:'Invite to follow · Links', invite_group:'Invite to group', sale_seed:'Bình luận seeding', browse_feed:'Lướt bảng tin', other:'Khác'};
const shortlinks = createShortlinksReport(() => report?.shortlinks, () => $('timezone').value);
let zazzleView = location.hash === '#zazzle-check-sale' ? 'sales' : 'overview', salesPage = 1;
try { const saved=localStorage.getItem('socialrun-report-timezone');$('timezone').value=['Asia/Ho_Chi_Minh','America/Halifax'].includes(saved)?saved:'Asia/Ho_Chi_Minh'; } catch {}
const zone=()=>$('timezone').value, fmt=(at,options={})=>at?new Intl.DateTimeFormat('vi-VN',{timeZone:zone(),...options}).format(new Date(at)):'—';
const date=at=>fmt(at,{day:'2-digit',month:'2-digit'}), full=at=>fmt(at,{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const eventTime=at=>fmt(at,{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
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

function actualTimeCells(task) {
  const start = timeTag(task.actualStartedAt, zone());
  const finish = timeTag(task.actualFinishedAt, zone());
  const previous = finish !== '—' && ['pending','running','partial','failed','unverified','stopped'].includes(task.executionState || task.state);
  return `<td class="task-time" data-title="Bắt đầu">${start}</td><td class="task-time" data-title="Kết thúc">${finish}${previous ? '<small>Lượt gần nhất</small>' : ''}</td>`;
}

function renderTaskEvents(events) {
  if (!events?.length) return '';
  return '<ol class="report-task-events">' + events.map(event => '<li><time datetime="' + escape(event.at) + '">' +
    escape(date(event.at) + ' ' + eventTime(event.at)) + '</time> · Lần ' + n(event.attempt) + ' · ' +
    escape(event.text) + '</li>').join('') + '</ol>';
}

function currentTasks() { return tasksFor(report?.days.find(day => day.date === $('day').value)); }

function saveSections(root) {
  for (const element of root.querySelectorAll('details[data-section]')) openedSections.set(element.dataset.section, element.open);
}

function renderDetail(task) {
  const info = timelines.get(task.id);
  if (!config?.taskTimelineUrl || info?.data) return renderTimeline(task, info?.data, openedSections, zone(), facebookLink);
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
  const root = $('detail-' + task.id);
  if (root && expandedTasks.has(task.id)) {
    saveSections(root);
    root.innerHTML = renderDetail(task);
  }
}

function renderLog(tasks) {
  const filters = {employee:$('employee').value, role:$('role').value, group:$('group').value,
    action:$('action').value, timelineStatus:$('task-status').value};
  const rows = filtered(tasks, filters);
  $('clear').hidden = !Object.values(filters).some(Boolean);
  $('log-count').textContent = rows.length === tasks.length ? n(rows.length) : n(rows.length) + '/' + n(tasks.length);
  saveSections($('log'));
  if (!rows.length) {
    $('log').innerHTML = empty(tasks.length ? 'Không có task khớp bộ lọc.' : 'Ngày này chưa có task.');
    return;
  }
  const focused = document.activeElement?.dataset?.expandTask;
  const body = rows.map(task => {
    const isOpen = expandedTasks.has(task.id);
    const identity = [task.employee, task.role !== task.employee && task.role, !isGroupInvite(task.action) && task.group].filter(Boolean).map(escape).join(' · ');
    const receipt = task.receipt || {}, progress = inviteProgress(task), lines = [];
    const status = TIMELINE_STATUSES[timelineStatus(task)];
    if (progress) {
      const follow = task.action === 'invite_follow';
      const count = follow ? progress.verified : progress.invited;
      lines.push('<strong>' + n(count) + '/' + n(progress.requested) +
        (follow ? ' lời mời đã xác nhận' : ' lời mời') + '</strong>');
      if (progress.unresolved) lines.push(n(progress.unresolved) + ' chưa có biên nhận');
      if (progress.accepted) lines.push(n(progress.verified) + ' xác nhận trực tiếp · ' + n(progress.accepted) + ' theo mẫu');
      const unassigned = progress.unattributed;
      if (follow && unassigned) lines.push(n(unassigned) + ' xác nhận chưa gắn được link');
      if (task.ignoreWallPosts) lines.push('Chỉ bài Group');
    }
    if (task.suiteInvites) {
      const suite = task.suiteInvites;
      const notes = {
        running: 'Đang mời', exhausted: 'Đã kiểm hết hai tab', partial: 'Còn phần chưa xác nhận',
        limit_reached: 'Đã đến số lượt kiểm tra đã cấu hình',
        unavailable: 'Không thấy mục mời', disabled: 'Đã tắt', already_run: 'Đã xử lý ở lượt trước', blocked: 'Bị chặn',
      };
      lines.push('Suite ' + n(suite.verified) + ' đã xác nhận (Reactions ' + n(suite.reactions) +
        ', Comments ' + n(suite.comments) + ')');
      if (notes[suite.state]) lines.push(notes[suite.state]);
      if (suite.unknownBatches) lines.push(n(suite.unknownBatches) + ' lô Suite chưa rõ kết quả');
      if (suite.unquantifiedBatches) lines.push(n(suite.unquantifiedBatches) + ' lô Suite chưa có số người');
    }
    if (task.logInvites) {
      const log = task.logInvites;
      lines.push('Log ' + n(log.verified) + ' đã xác nhận');
      lines.push(n(log.checkedCards) + ' thẻ bài đã kiểm tra · ' + n(log.refreshes) + ' lượt làm mới');
      if (log.unknownBatches) lines.push(n(log.unknownBatches) + ' lô Log chưa rõ kết quả');
      if (log.unquantifiedBatches) lines.push(n(log.unquantifiedBatches) + ' lô Log chưa có số người');
    }
    const result = taskLabel(task);
    if (result !== status.label) lines.push(escape(result));
    if (task.outcome?.detail) lines.push(escape(task.outcome.detail));
    if (task.errorCode && task.errorCode !== 'UNCLASSIFIED_FAILURE' && ['bad','warm'].includes(status.tone)) {
      lines.push('<code>' + escape(task.errorCode) + '</code>');
    }
    if (receipt.url) lines.push(facebookLink(receipt.url, 'Mở bài đã ghi nhận'));
    const id = escape(task.id);
    return `<tr data-id="${id}">${actualTimeCells(task)}<th scope="row" class="task-name">
      <button type="button" data-expand-task="${id}" aria-expanded="${isOpen}" aria-controls="detail-${id}">
        <span class="task-caret" aria-hidden="true">${isOpen ? '▾' : '▸'}</span>${escape(taskHeading(task))}</button>
      <div>${identity}</div></th><td><span class="badge ${status.tone}">${status.label}</span>
      ${lines.length ? '<div>' + lines.join(' · ') + '</div>' : ''}</td></tr>
      <tr class="task-detail-row"${isOpen ? '' : ' hidden'}><td id="detail-${id}" colspan="4">${isOpen ? renderDetail(task) : ''}</td></tr>`;
  });
  $('log').innerHTML = '<table class="task-results"><thead><tr><th scope="col" class="task-time">Bắt đầu</th>' +
    '<th scope="col" class="task-time">Kết thúc</th><th scope="col">Task</th><th scope="col">Trạng thái và kết quả</th>' +
    '</tr></thead><tbody>' + body.join('') + '</tbody></table>';
  if (focused) [...$('log').querySelectorAll('[data-expand-task]')].find(button => button.dataset.expandTask === focused)?.focus({preventScroll:true});
  for (const task of rows) if (expandedTasks.has(task.id)) void loadTimeline(task);
}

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
  $('report-title').textContent = zazzle ? 'Báo cáo Zazzle' : tab === 'shortlinks' ? 'Traffic Shortlinks' : 'Nhật ký công việc';
  $('report-intro').textContent = zazzle ? 'Earnings, Pending và Payment theo ngày.' : tab === 'shortlinks'
    ? 'Lượt click, nguồn truy cập và traffic của từng link.' : 'Kết quả theo thứ tự trong lịch.';
  if (tab === 'shortlinks') shortlinks.render();
}
let selectedTask = '';
function renderActiveTasks() {
  const day = $('day').value;
  const active = activeTasksFor(report, day).filter(task => task.day === day);
  const focused = $('active-task-tabs').contains(document.activeElement);
  const task = active.find(item => item.id === selectedTask) ?? active[0];
  selectedTask = task?.id || '';
  const tabs = $('active-task-tabs');
  tabs.hidden = !task;
  tabs.innerHTML = active.map(item => '<button type="button" role="tab" id="report-task-' + escape(item.id) +
    '" aria-controls="active-task-content" aria-selected="' + (item.id === selectedTask) + '" tabindex="' +
    (item.id === selectedTask ? 0 : -1) + '" data-task="' + escape(item.id) + '">' +
    escape([item.employee,taskHeading(item),item.role !== item.employee ? item.role : null].filter(Boolean).join(' · ')) + '</button>').join('');
  if (focused && task) tabs.querySelector('[aria-selected="true"]')?.focus();
  const content = $('active-task-content');
  if (!task) {
    content.removeAttribute('aria-labelledby');
    content.removeAttribute('role');
    content.textContent = 'Hiện không có task đang chạy.';
    return;
  }
  content.setAttribute('role','tabpanel');
  content.setAttribute('aria-labelledby','report-task-' + selectedTask);
  const progress = [task.requested != null ? n(task.verified) + '/' + n(task.requested) + ' lời mời đã xác nhận'
    : task.followMode && task.verified != null ? n(task.verified) + ' lời mời đã xác nhận' : '',
    task.unknownBatches ? n(task.unknownBatches) + ' lô chưa có biên nhận' : '',
    task.unresolved ? n(task.unresolved) + ' chờ đối soát' : '',
    task.zeroInviteStreak != null ? n(task.zeroInviteStreak) + '/' + n(task.zeroInviteLimit) + ' lượt cuộn liên tiếp mời 0' : '',
    task.checkedLinks != null ? n(task.checkedLinks) + ' link đã xử lý' : task.visitedLinks != null ? n(task.visitedLinks) + ' link đã mở' : '',
    task.remainingLinks != null ? n(task.remainingLinks) + ' link còn lại' : ''].filter(Boolean);
  const identity = [!isGroupInvite(task.action) && task.group,task.day !== day ? 'Lịch ' + reportDate(task.day) : ''].filter(Boolean);
  content.innerHTML = '<strong>' + escape(task.stage) + '</strong><p>' + escape([...identity,...progress].join(' · ')) +
    '</p>' + (task.postUrl ? '<p>' + facebookLink(task.postUrl, 'Mở bài ' + task.postSurface + ' đang xử lý') + '</p>' : '') +
    '<small>Cập nhật cuối · ' + escape(date(task.updatedAt) + ' ' + eventTime(task.updatedAt)) +
    '</small>' + renderTaskEvents(task.events);
}
$('active-task-tabs').addEventListener('click', e => {
  const tab = e.target.closest('button[data-task]');
  if (tab) { selectedTask = tab.dataset.task; renderActiveTasks(); }
});
$('active-task-tabs').addEventListener('keydown', e => {
  const tabs = [...$('active-task-tabs').querySelectorAll('button')], pos = tabs.indexOf(e.target);
  if (pos < 0) return;
  const target = {ArrowRight:(pos + 1) % tabs.length,ArrowLeft:(pos + tabs.length - 1) % tabs.length,Home:0,End:tabs.length-1}[e.key];
  if (target != null) { e.preventDefault(); selectedTask = tabs[target].dataset.task; renderActiveTasks(); }
});

function render() {
  if(!report)return;
  const previous=$('day').value;
  const dates = [...new Set([...report.days.map(day=>day.date), ...Object.keys(report.liveLanes || {})])].sort().reverse();
  setOptions($('day'),dates.map(day=>[day,day.split('-').reverse().join('/')]));
  if (!dates.includes(previous) && dates.length) {
    const active = activeTasksFor(report, report.liveDay).find(task => dates.includes(task.day));
    $('day').value = active?.day || report.days[0]?.date || dates[0];
  }
  const day=report.days.find(d=>d.date===$('day').value),tasks=tasksFor(day);
  setOptions($('employee'),[...new Map((day?.employees??[]).map(e=>[e.employeeId,e.employee])).entries()],'Mọi nhân viên');
  const alphabetical = (left, right) => left[1].localeCompare(right[1], 'vi');
  const roleLabels = new Map(tasks.map(t => [taskRoleId(t), `${t.role || t.employee} · ${t.roleKind === 'page' ? 'Page' : 'Profile'}`]));
  setOptions($('role'), [...roleLabels.entries()].sort(alphabetical), 'Mọi Page / profile');
  setOptions($('action'), Object.entries(taskTypes), 'Mọi loại task');
  setOptions($('task-status'), Object.entries(TIMELINE_STATUSES).map(([id, state]) => [id, state.label]), 'Mọi trạng thái');
  const groupLabels = new Map(tasks.map(t=>[t.group||(t.action==='wall_post'?'Wall':t.action==='story'?'Story':t.label),t.groupContentMissing]));
  setOptions($('group'),[...groupLabels.keys()].sort().map(g=>[g,g+(groupLabels.get(g)?' · Chưa gán kho content':'')]),'Mọi nơi đăng');
  renderActiveTasks();renderLog(tasks);renderZazzle();shortlinks.render();syncStatus();
}
async function refresh() {
  if(busy)return;busy=true;$('refresh').disabled=true;
  try {
    if(!config){const r=await fetch('./config.json',{cache:'no-store'});if(!r.ok)throw Error();config=await r.json();}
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
    if(!report||new Date(data.generatedAt)>=new Date(report.generatedAt))report=data;
    fetchFailed=false;$('error').hidden=true;render();
  } catch {
    fetchFailed=true;$('error').textContent=report?'Chưa tải được bản mới. Trang vẫn giữ dữ liệu gần nhất và sẽ tự thử lại.':'Chưa tải được report. Hãy kiểm tra mạng rồi bấm Làm mới; trang sẽ tự thử lại.';$('error').hidden=false;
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
$('day').addEventListener('change',()=>{ selectedTask=''; for (const id of reportFilters) $(id).value=''; render(); });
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
