export const DONE = new Set(['published', 'pending_approval', 'invited', 'boundary', 'surveyed', 'commented', 'meta_scheduled', 'done']);
export const LABELS = {pending:'Chưa chạy',running:'Đang chạy',published:'Đã đăng',pending_approval:'Chờ duyệt',invited:'Đã mời',commented:'Đã đăng bình luận',meta_scheduled:'Đã đặt lịch trên Meta',done:'Đã hoàn tất',failed:'Bị gián đoạn',partial:'Còn phần chưa thực hiện',unverified:'Cần xác minh',stopped:'Đã dừng',cancelled:'Đã hủy',skipped:'Đã qua giờ chạy',ignored:'Bỏ qua',boundary:'Đã chạy thử',surveyed:'Đã khảo sát',paused:'Tạm dừng',waiting:'Chờ xử lý'};

// Old snapshots may still contain internal identifiers. Never echo them in text or tooltips.
export function businessText(value) {
  const text = String(value || '').trim();
  if (text === 'FOLLOW_SUITE_LIMIT_1000') return 'Đã dừng Suite vì Facebook báo giới hạn 1.000 lượt mời trong 24 giờ. Ca này sẽ không tự chạy lại.';
  if (/WORK_DATE_CHANGED|QUOTA_DAY_ENDED/.test(text)) return 'Ca cũ đã dừng khi sang ngày. Số đã mời được giữ nguyên.';
  if (/LOGIN_REQUIRED|FACEBOOK_CHECKPOINT/.test(text)) return 'Cần người phụ trách đăng nhập và xác minh tài khoản.';
  if (/NETWORK_|_OFFLINE|_CONNECTION/.test(text)) return 'Mất kết nối. Cần kiểm tra mạng.';
  if (/FOLLOW_COVERAGE|REACTION_|REACTOR_|FOLLOW_SOURCE/.test(text)) return 'Chưa đọc hết nguồn mời.';
  if (/INVITE_UNKNOWN|_UNVERIFIED/.test(text)) return 'Cần đối chiếu kết quả trước khi tiếp tục.';
  if (/\b[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+\b|\b\w+(?:Error|Exception)\b|Worker báo lỗi/.test(text))
    return 'Công việc bị gián đoạn. Chưa xác định được nguyên nhân.';
  return text;
}

export function inviteScans(rows) {
  if (!Array.isArray(rows) || !rows.length) return [];
  let total = 0;
  return rows.map(row => {
    const verified = Number.isInteger(row.verified) && row.verified >= 0 ? row.verified : null;
    if (verified !== null && total !== null) total += verified;
    if (row.state === 'missing') total = null;
    if (Number.isInteger(row.cumulative) && row.cumulative >= 0) total = row.cumulative;
    const status = row.state === 'pending' ? 'Chờ xác minh' : row.state === 'reading' ? 'Đang quét'
      : row.state === 'done' && verified !== null ? '' : row.state === 'missing' ? 'Chưa lưu số từng lần' : 'Chưa lưu số liệu';
    return {...row, status, count:status && !verified ? null : verified, total};
  });
}
export const PLAN_LABELS = {planned:'Chưa bật',armed:'Đang chờ lịch',running:'Đang chạy',paused:'Tạm dừng',stopping:'Đang dừng',stopped:'Đã dừng',failed:'Đã kết thúc có lỗi',interrupted:'Bị gián đoạn',completed:'Đã kết thúc',completed_with_pending:'Còn việc chưa xong'};
export const TASK_STATUSES = {
  done: {label:'Thành công', tone:'good'},
  waiting: {label:'Chờ tới lượt', tone:''},
  retry: {label:'Chờ thử lại', tone:'warm'},
  failed: {label:'Thất bại', tone:'bad'},
};
export const REPORT_RESULTS = {
  done: {label:'Thành công', tone:'good'},
  partial: {label:'Thành công 1 phần', tone:'warm'},
  failed: {label:'Thất bại', tone:'bad'},
};

export function reportResult(task) {
  const execution = task.executionState || task.state;
  if (task.version === 2 && ['unverified', 'stopped'].includes(execution)) return null;
  const ended = task.ownerClosed || task.state === 'ignored' || task.outcome?.scheduleEnded || task.outcome?.code === 'SCHEDULE_DISPATCH_ENDED';
  if (task.waiting || ['paused','waiting'].includes(execution)) return null;
  if (!ended && ['pending', 'running', 'preparing'].includes(execution) && task.recovery?.state !== 'failed') return null;

  const surface = task.suiteInvites || task.logInvites;
  const missing = task.outcome?.kind === 'error' || task.state === 'unverified' || surface?.unknownBatches > 0;
  if (task.state === 'partial' || execution === 'partial' || incompleteFollow(task)) return 'partial';
  const finishedSurface = task.outcome?.kind === 'done' &&
    ['exhausted', 'limit_reached', 'already_run'].includes(surface?.state);
  if (!missing && (confirmed(task) || finishedSurface)) return 'done';
  if (task.receipt?.confirmed || task.invitationProgress?.verified > 0 || surface?.verified > 0 ||
      task.suiteInvites?.activatedBatches > 0) return 'partial';
  return 'failed';
}
export const TIMELINE_STATUSES = {
  queued: {label:'Chờ tới lượt', tone:''}, running: {label:'Đang chạy', tone:'running'},
  retry: {label:'Chờ thử lại', tone:'warm'}, approval: {label:'Đã gửi · Chờ duyệt', tone:'warm'},
  partial: {label:'Hoàn thành một phần', tone:'warm'}, unverified: {label:'Chờ biên nhận', tone:'warm'},
  done: {label:'Thành công', tone:'good'}, exhausted: {label:'Đã kiểm hết nguồn mời', tone:'good'},
  failed: {label:'Lỗi', tone:'bad'}, paused: {label:'Tạm dừng', tone:'warm'},
  stopped: {label:'Đã dừng', tone:''}, skipped: {label:'Bỏ qua / Hết giờ', tone:''},
  accepted: {label:'Đã chốt kết quả', tone:''},
};

export function timelineStatus(task) {
  if (task.scheduleEnded) return 'stopped';
  const execution = task.executionState || task.state;
  if (execution === 'paused') return 'paused';
  if (task.waiting || execution === 'waiting') return 'retry';
  if (task.outcome?.kind === 'partial') return 'partial';
  if (task.ownerClosed || task.state === 'ignored' || execution === 'cancelled' || execution === 'skipped' || task.outcome?.scheduleEnded || task.outcome?.code === 'SCHEDULE_DISPATCH_ENDED') return 'skipped';
  if (task.recovery?.state === 'accepted') return 'accepted';
  if (task.planState === 'stopping' && execution === 'running' || task.statusDetail?.startsWith('Đang dừng')) return 'stopped';
  if (execution === 'running' || execution === 'preparing') return 'running';
  if (incompleteFollow(task)) return 'partial';
  if (task.outcome?.kind === 'exhausted' || followExhausted(task)) return 'exhausted';
  if (task.state === 'pending_approval' && task.receipt?.confirmed) return 'approval';
  if (task.state === 'unverified' || task.suiteInvites?.unknownBatches || task.logInvites?.unknownBatches || task.invitationProgress?.unresolved || task.recovery?.state === 'reconcile') return 'unverified';
  if (task.state === 'partial' || execution === 'partial') return 'partial';
  if (confirmed(task)) return 'done';
  if (execution === 'stopped') return 'stopped';
  if (execution === 'pending' && (task.planState === 'paused' || task.queueState === 'paused')) return 'paused';
  if (taskStatus(task) === 'retry') return 'retry';
  return taskStatus(task) === 'waiting' ? 'queued' : 'failed';
}

export function taskRoleId(task) {
  return task.roleId || (task.roleKind === 'page' ? 'page:' + task.role : 'account:' + (task.employeeId || task.role));
}
function followExhausted(task) {
  const r=task.receipt;
  return task.action==='invite_follow' && ['invited','partial'].includes(task.state) && r?.kind==='invitation'
    && r.confirmed===true && r.queueExhausted===true && r.invited===r.verified
    && r.shortfall>0 && r.shortfall===r.requested-r.verified;
}
const unreadOutcomes = new Set(['stuck_five_days', 'stuck_deferred', 'load_exhausted', 'end_unverified', 'invite_attempts_exhausted']);
function incompleteFollow(task) {
  const progress = task.invitationProgress || task.receipt;
  if (sharedQuotaReached(task)) return false;
  return task.action === 'invite_follow' && ['invited','partial'].includes(task.state)
    && progress?.verified < progress?.requested
    && (progress.unreadLinks > 0 || task.followLinks?.some(link => unreadOutcomes.has(link.outcome)));
}
export function sharedQuotaReached(task) {
  const shared = task.receipt?.sharedQuota;
  return task.action === 'invite_follow' && task.receipt?.confirmed === true &&
    Number.isInteger(shared?.limit) && shared.limit > 0 && shared.confirmed >= shared.limit;
}
export function taskLabel(task) {
  if (task.scheduleEnded) return 'Đã dừng theo giờ kết thúc';
  if (sharedQuotaReached(task)) return 'Đã đủ chỉ tiêu Links trong ngày';
  if (incompleteFollow(task)) return 'Chưa kiểm hết người mời';
  if (task.outcome?.label) return task.outcome.label;
  if (followExhausted(task)) {
    const {receipt}=task;
    return receipt.sourceScope==='selection' ? 'Đã kiểm hết link đã chọn' : 'Hết người mời';
  }
  if (task.statusDetail?.startsWith('Đang dừng')) return 'Đang dừng';
  if (task.statusDetail?.startsWith('Đã dừng')) return 'Đã dừng';
  return LABELS[task.state] || task.state;
}
export function inviteProgress(task) {
  if (task.followMode === 'suite' || task.followMode === 'log') return null;
  if (task.invitationProgress) return task.invitationProgress;
  if (!task.action?.startsWith('invite_') && task.receipt?.kind !== 'invitation') return null;
  const r = task.receipt;
  const verified = r?.confirmed ? r.verified ?? 0 : task.followCheck?.verified ?? 0;
  const invited = r?.confirmed ? r.invited ?? verified : verified;
  return {invited, requested:r?.requested ?? task.quantity ?? 0, verified,
    accepted:r?.confirmed ? r.acceptedSampleCount ?? Math.max(0, invited - verified) : 0};
}
export function surfaceInviteTotals(tasks) {
  const totals = {};
  for (const task of tasks) {
    for (const [label, result] of [['Suite', task.suiteInvites], ['Log', task.logInvites]]) {
      if (Number.isInteger(result?.verified)) totals[label] = (totals[label] ?? 0) + result.verified;
    }
  }
  return totals;
}

export function confirmed(task) {
  if (incompleteFollow(task)) return false;
  return task.outcome?.kind === 'exhausted' || DONE.has(task.state) && (['boundary','surveyed'].includes(task.state) || task.receipt?.confirmed === true);
}
export function taskStatus(task) {
  if (task.scheduleEnded) return 'stopped';
  if (confirmed(task)) return 'done';
  if (task.reportStatus === TASK_STATUSES.retry.label) return 'retry';
  if (task.reportStatus === TASK_STATUSES.failed.label || incompleteFollow(task)) return 'failed';
  if (task.reportStatus === TASK_STATUSES.waiting.label || task.state === 'ignored') return 'waiting';
  const execution = task.executionState || task.state;
  if (execution === 'running' || execution === 'preparing') return 'waiting';
  if (execution === 'pending') {
    if (task.outcome?.kind === 'blocked' || task.recovery?.state === 'failed') return 'failed';
    if (['armed','running'].includes(task.planState) && ['retry','reconcile','continue','wait_session'].includes(task.recovery?.state)) return 'retry';
    return 'waiting';
  }
  return 'failed';
}
export function tasksFor(day) {
  return (day?.employees ?? []).flatMap(employee => employee.tasks.map(task => ({...task,
    ...(incompleteFollow(task) ? {state:'partial'} : followExhausted(task) ? {state:'invited',errorCode:''} : {}),
    employee:employee.employee, employeeId:employee.employeeId, planState:employee.state})))
    .sort((a,b) => (a.version === 2 && b.version === 2 ? Number(!a.scheduledAt) - Number(!b.scheduledAt) : 0)
      || (a.queueOrder ?? Infinity) - (b.queueOrder ?? Infinity)
      || (a.scheduledAt || '').localeCompare(b.scheduledAt || '') || (a.position ?? 0) - (b.position ?? 0)
      || a.employee.localeCompare(b.employee));
}
export function scheduleDays(report) {
  const days = new Map();
  for (const [version, rows] of [['v1', report?.days], ['v2', report?.scheduleV2Days]]) {
    for (const day of rows ?? []) days.set(day.date, {...days.get(day.date), [version]: day});
  }
  return days;
}

export function summary(tasks) {
  const statuses = tasks.map(taskStatus);
  return {total:tasks.length, done:statuses.filter(s => s === 'done').length,
    approval:tasks.filter((t, i) => statuses[i] === 'done' && t.state === 'pending_approval').length,
    failed:statuses.filter(s => s === 'failed').length, running:tasks.filter(t => (t.executionState || t.state) === 'running').length,
    waiting:statuses.filter(s => s === 'waiting').length,
    invited:tasks.reduce((n,t) => n + (inviteProgress(t)?.invited ?? (t.state === 'invited' && t.receipt?.confirmed ? t.receipt.invited ?? 0 : 0)), 0)};
}
export function filtered(tasks, filters) {
  return tasks.filter(t => {
    const status = taskStatus(t);
    return (!filters.employee || t.employeeId === filters.employee)
      && (!filters.role || taskRoleId(t) === filters.role)
      && (!filters.group || (t.group || (t.action === 'wall_post' ? 'Wall' : t.action === 'story' ? 'Story' : t.label)) === filters.group)
      && matchesAction(t.action, filters.action, t.followMode)
      && (!filters.timelineStatus || timelineStatus(t) === filters.timelineStatus)
      && (!filters.result || reportResult(t) === filters.result)
      && (!filters.status || filters.status === 'all' || filters.status === status);
  });
}

function matchesAction(action, filter, mode) {
  if (!filter) return true;
  if (filter.startsWith('follow_')) return action === 'invite_follow' && filter === 'follow_' + (mode || 'links');
  if (filter === 'invite_group') return isGroupInvite(action);
  if (filter === 'wall_story') return action === 'wall_post' || action === 'story';
  return action === filter;
}
export function isGroupInvite(action) {
  return action === 'invite_group_chrome' || action === 'invite_group_ld';
}
export function tone(state) { return ['published','invited','boundary','surveyed','commented'].includes(state) ? 'good' : ['failed','partial','unverified'].includes(state) ? 'bad' : ['pending_approval','skipped'].includes(state) ? 'warm' : state === 'running' ? 'running' : ''; }

export const ZAZZLE_STATES = {
  queued:'Chờ chạy', running:'Đang chạy', needs_attention:'Cần xử lý', done:'Hoàn tất',
  partial:'Hoàn tất một phần', failed:'Lỗi', stopped:'Đã dừng',
};
export const SALE_STATES = {pending:'Pending', cleared:'Cleared', canceled:'Cancelled'};

export function zazzleSales(period, { start = '', end = '', product = '', status = '' } = {}) {
  if (!Array.isArray(period?.salesByProduct)) return null;
  const ranged = Boolean(start || end);
  const from = start || (ranged ? period.start : period.latest_closed || period.end);
  const to = end || (ranged ? period.end : from);
  const pid = product.trim();
  const rows = period.salesByProduct.filter(([day, id, state]) => day >= from && day <= to &&
    (!pid || id.includes(pid)) && (!status || state === status));
  return {from, to, rows, complete: allClosed(period.coverage ?? [], from, to)};
}
const isoDay = date => date.toISOString().slice(0, 10);
function offsetDay(day, delta) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + delta);
  return isoDay(date);
}

function amountTotal(rows, field) {
  const totals = new Map();
  for (const row of rows) {
    for (const {currency, cents} of row[field] ?? []) {
      totals.set(currency, (totals.get(currency) ?? 0) + cents);
    }
  }
  return Array.from(totals, ([currency, cents]) => ({currency, cents})).sort((a, b) => a.currency.localeCompare(b.currency));
}

function allClosed(segments, start, end) {
  const rows = segments.filter(row => row.start <= end && row.end >= start);
  return rows.length > 0 && rows[0].start <= start && rows.at(-1).end >= end
    && rows.every(row => row.accounts > 0 && row.closed === row.accounts);
}

export function zazzlePeriod(period, { start = '', end = '' } = {}) {
  if (!period?.start || !period.end) return null;
  const ranged = Boolean(start || end);
  const coverage = period.coverage;
  const latest = coverage ? period.latest_closed : period.end;
  if (!ranged && !latest) return null;
  const requestedStart = start || (ranged ? period.start : latest);
  const requestedEnd = end || (ranged ? period.end : latest);
  const from = requestedStart < period.start ? period.start : requestedStart;
  const to = requestedEnd > period.end ? period.end : requestedEnd;
  if (from > to) return null;
  const sales = (period.days ?? []).filter(row => from <= row.day && row.day <= to);
  const pendingDays = (ranged ? sales : [3, 2, 1].map(delta => {
    const day = offsetDay(to, -delta);
    return (period.days ?? []).find(row => row.day === day) ?? {day, pending: [], covered: day >= period.start};
  })).map(row => {
    if (!coverage) return row;
    const status = coverage.find(segment => segment.start <= row.day && segment.end >= row.day);
    return {...row, covered: allClosed(coverage, row.day, row.day), coverage: status};
  });

  const monthStart = new Date(to.slice(0, 7) + '-01T00:00:00Z');
  if (!ranged) monthStart.setUTCMonth(monthStart.getUTCMonth() - 2);
  const threshold = isoDay(monthStart);
  const firstPayment = ranged ? from : (coverage || threshold > period.start ? threshold : period.start);
  const payments = new Map();
  const month = new Date(firstPayment.slice(0, 7) + '-01T00:00:00Z');
  while (isoDay(month) <= to) {
    const key = isoDay(month).slice(0, 7);
    if (coverage) {
      const startDay = isoDay(month) < firstPayment ? firstPayment : isoDay(month);
      const next = new Date(month);
      next.setUTCMonth(next.getUTCMonth() + 1);
      const monthEnd = offsetDay(isoDay(next), -1);
      payments.set(key, {month: key, count: 0, amounts: [], complete: allClosed(period.payment_coverage ?? [], startDay, monthEnd < to ? monthEnd : to)});
    } else {
      payments.set(key, {month: key, count: 0, cents: 0});
    }
    month.setUTCMonth(month.getUTCMonth() + 1);
  }
  for (const row of period.payments ?? []) {
    if (row.day < firstPayment || row.day > to) continue;
    const entry = payments.get(row.day.slice(0, 7));
    entry.count += row.count;
    if (coverage) entry.amounts = amountTotal([entry, row], 'amounts');
    else entry.cents += row.cents;
  }
  const balances = (period.balanceHistory ?? []).filter(row => row.day && row.day <= to);
  const balance = !ranged && coverage ? period.balance : (balances.sort((a, b) => b.day.localeCompare(a.day))[0]
    ?? (period.balance?.day && period.balance.day <= to ? period.balance : null));
  const last = (period.payments ?? []).filter(row => firstPayment <= row.day && row.day <= to)
    .sort((a,b) => b.day.localeCompare(a.day))[0];
  return { start: from, end: to, ranged, adjusted: from !== requestedStart || to !== requestedEnd, balance,
    complete: coverage ? allClosed(coverage, from, to) : true, last_payment_day: last,
    previous: !ranged ? period.previous : null,
    sales: sales.reduce((count, row) => count + row.count, 0),
    unknown: sales.reduce((count, row) => count + row.unknown_amounts, 0),
    total: amountTotal(sales, 'total'), pending: amountTotal(sales, 'pending'), cleared: amountTotal(sales, 'cleared'),
    days: pendingDays, payments: [...payments.values()].reverse() };
}

export function activeTasksFor(report, day) {
  const active = report?.activeTasks ?? [];
  return day === report?.liveDay ? active : active.filter(task => task.day === day);
}
