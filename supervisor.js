// supervisor.js
import { state } from "./state.js";
import { showToast, escapeHtml } from "./utils.js";
import { renderQIPLeadPanel, STALLED_DAYS, UNAVAILABLE_NOTE, activityLabel, isStalled, stageLabel, readinessColour, matchesSearch, sortProjects, refreshedLabel } from "./qip-lead.js";
import { renderEMQIATForm } from "./emqiat.js";
import { assessEmqiat } from "./emqiat-shared.js";
import { db } from "./config.js";
import { logProjectAccessEvent } from "./audit-log.js";
import { getMyRoleRequest } from "./role-requests.js";
import { projectFingerprint, signOffTrustNotes } from "./signoff-trust.js";
import { computeReadiness, allMeasurePoints, lastActivityDate, reviewRequest, isoAfter, formatUkDate } from "./project-metrics.js";

// ─── Supervisor Overview (shown instead of project list) ─────────────────────
const supView = { q: '', filter: 'all', sort: 'pending' };
let supLast = { container: null, projects: [], opts: {} };

const SUP_FILTERS = [
    { key: 'all', label: 'All', test: () => true },
    { key: 'asked', label: 'Review asked for', test: p => !!p._reviewAskedAt },
    { key: 'pending', label: 'Not signed off', test: p => !p._signedOff && !p._unavailable },
    { key: 'signed', label: 'Signed off', test: p => !!p._signedOff },
    { key: 'attention', label: 'Stalled', test: p => isStalled(p) }
];

function supVisible() {
    const f = SUP_FILTERS.find(x => x.key === supView.filter) || SUP_FILTERS[0];
    const rows = supLast.projects.map((p, idx) => ({ ...p, _idx: idx }));
    return sortProjects(rows.filter(p => f.test(p) && matchesSearch(p, supView.q)), supView.sort);
}

function supCardHtml(proj) {
    const d = proj._data || {};
    const title = d.meta?.title || proj.projectTitle || 'Untitled QIP';
    const progress = proj._progress || 0;
    const stage = stageLabel(proj._stage);
    const stalled = isStalled(proj);
    const statusBadge = proj._unavailable
        ? `<span class="inline-flex items-center gap-1 bg-red-100 text-red-700 text-[11px] font-bold px-2 py-0.5 rounded-full"><i data-lucide="alert-circle" class="w-3 h-3"></i> Unavailable</span>`
        : proj._signedOff
            ? `<span class="inline-flex items-center gap-1 bg-emerald-100 text-emerald-700 text-[11px] font-bold px-2 py-0.5 rounded-full" title="${escapeHtml(proj._signedOffBy ? 'Signed off by ' + proj._signedOffBy + (proj._signedOffDate ? ' on ' + proj._signedOffDate : '') : '')}"><i data-lucide="check-circle" class="w-3 h-3"></i> Signed off${proj._signedOffDate ? ' ' + escapeHtml(proj._signedOffDate) : ''}</span>` + (proj._signOffChanged ? ` <span class="inline-flex items-center gap-1 bg-amber-100 text-amber-900 text-[11px] font-bold px-2 py-0.5 rounded-full">Changed since sign-off</span>` : '')
            : proj._reviewAskedAt
                ? `<span class="inline-flex items-center gap-1 bg-purple-100 text-purple-800 text-[11px] font-bold px-2 py-0.5 rounded-full"><i data-lucide="hand" class="w-3 h-3"></i> Review asked for ${escapeHtml(formatUkDate(proj._reviewAskedAt))}</span>`
            : stalled
                ? `<span class="inline-flex items-center gap-1 bg-amber-100 text-amber-800 text-[11px] font-bold px-2 py-0.5 rounded-full" title="No activity for ${STALLED_DAYS}+ days"><i data-lucide="clock-alert" class="w-3 h-3"></i> Stalled</span>`
                : `<span class="inline-flex items-center gap-1 bg-indigo-100 text-indigo-700 text-[11px] font-bold px-2 py-0.5 rounded-full"><i data-lucide="activity" class="w-3 h-3"></i> In progress</span>`;
    return `
    <div class="bg-white rounded-2xl border ${stalled ? 'border-amber-200' : 'border-slate-200'} shadow-sm hover:shadow-md transition-all overflow-hidden flex flex-col">
        <div class="bg-gradient-to-r from-slate-700 to-slate-800 px-5 py-4">
            <h3 class="font-bold text-white text-sm leading-tight line-clamp-2" title="${escapeHtml(title)}">${escapeHtml(title)}</h3>
            <p class="text-slate-300 text-xs mt-1 flex items-center gap-2 flex-wrap">
                <span>Trainee: ${escapeHtml(proj.traineeName || 'Unknown')}${proj.traineeEmail && proj.traineeEmail !== proj.traineeName ? ` <span class="text-slate-300/90">(${escapeHtml(proj.traineeEmail)})</span>` : ''}</span>
                ${stage ? `<span class="bg-white/15 text-white px-1.5 py-0.5 rounded text-[10px] font-bold">${stage}</span>` : ''}
            </p>
        </div>
        <div class="p-4 flex-1 flex flex-col">
            <div class="flex items-center justify-between mb-3 gap-2">
                ${statusBadge}
                <span class="text-[11px] ${stalled ? 'text-amber-700 font-semibold' : 'text-slate-400'}">${activityLabel(proj._lastActivity)}</span>
            </div>
            <div class="mb-3">
                <div class="flex justify-between text-xs text-slate-500 mb-1">
                    <span title="Same readiness score the trainee sees on their dashboard">Portfolio readiness</span><span class="font-bold">${progress}%${proj._readinessTotal ? ` <span class="font-normal text-slate-400">(${proj._readinessMet}/${proj._readinessTotal})</span>` : ''}</span>
                </div>
                <div class="h-2 bg-slate-100 rounded-full">
                    <div class="${readinessColour(progress)} h-2 rounded-full transition-all" style="width:${progress}%"></div>
                </div>
            </div>
            <div class="grid grid-cols-3 gap-2 mb-4 text-center">
                <div class="bg-slate-50 rounded-lg p-2"><div class="font-bold text-slate-800">${proj._dataPoints || 0}</div><div class="text-[10px] text-slate-400">Data pts</div></div>
                <div class="bg-slate-50 rounded-lg p-2"><div class="font-bold text-slate-800">${proj._pdsaCount || 0}</div><div class="text-[10px] text-slate-400">PDSA cycles</div></div>
                <div class="bg-slate-50 rounded-lg p-2"><div class="font-bold text-slate-800">${proj._teamCount || 0}</div><div class="text-[10px] text-slate-400">Team</div></div>
            </div>
            ${proj._reviewNote ? `<p class="text-xs text-slate-700 bg-purple-50 border border-purple-200 rounded-lg p-2 mb-3 break-words whitespace-pre-line">${escapeHtml(proj._reviewNote)}</p>` : ''}
            ${proj._unavailable ? `<p class="text-xs text-slate-600 mb-3">${UNAVAILABLE_NOTE}</p>` : ''}
            <div class="grid grid-cols-2 gap-2 mt-auto">
                <button onclick="window.viewSupervisedProjectReadOnly(${proj._idx})" ${proj._unavailable ? 'disabled' : ''}
                    class="w-full bg-slate-100 text-slate-700 py-2 rounded-lg text-xs font-bold hover:bg-slate-200 transition-colors flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed">
                    <i data-lucide="eye" class="w-3.5 h-3.5"></i> View Full Project
                </button>
                <button onclick="window.reviewSupervisedProject(${proj._idx})" ${proj._unavailable ? 'disabled' : ''}
                    class="w-full bg-teal-600 text-white py-2 rounded-lg text-xs font-bold hover:bg-teal-700 transition-colors flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed">
                    <i data-lucide="clipboard-check" class="w-3.5 h-3.5"></i> ${proj._signedOff ? 'View Sign-off' : 'Review &amp; Sign Off'}
                </button>
            </div>
        </div>
    </div>`;
}

function renderSupCards() {
    const grid = document.getElementById('sup-cards');
    const count = document.getElementById('sup-visible-count');
    if (!grid) return;
    const rows = supVisible();
    if (count) count.textContent = `Showing ${rows.length} of ${supLast.projects.length}`;
    if (!supLast.projects.length) {
        grid.innerHTML = `<div class="md:col-span-2 xl:col-span-3 bg-white rounded-2xl border border-slate-200 p-10 text-center">
            <i data-lucide="inbox" class="w-10 h-10 text-slate-300 mx-auto mb-3"></i>
            <p class="text-slate-600 font-semibold">No trainees have shared a QIP with you yet</p>
            <p class="text-slate-400 text-sm mt-1">Once a trainee adds your email under Settings → Project access, their project appears here for review and sign-off.</p>
        </div>`;
    } else if (!rows.length) {
        grid.innerHTML = `<div class="md:col-span-2 xl:col-span-3 bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
            No projects match these filters. <button onclick="window.supResetFilters()" class="text-teal-700 font-semibold hover:underline">Clear filters</button>
        </div>`;
    } else {
        grid.innerHTML = rows.map(supCardHtml).join('');
    }
    if (typeof lucide !== 'undefined') lucide.createIcons({ nodes: [grid] });
}

export function renderSupervisorOverview(container, supervisedProjects, opts = {}) {
    if (!container) return;
    supLast = { container, projects: supervisedProjects || [], opts };
    const all = supLast.projects;
    const total = all.length;
    const signedOffCount = all.filter(p => p._signedOff).length;
    const pendingCount = all.filter(p => !p._signedOff && !p._unavailable).length;
    const stalledCount = all.filter(isStalled).length;
    const askedCount = all.filter(p => p._reviewAskedAt).length;
    const stat = (n, label, filter) => `
        <button onclick="window.supSetFilter('${filter}')" class="bg-white/10 hover:bg-white/20 rounded-xl p-3 text-center transition-colors ${supView.filter === filter ? 'ring-2 ring-white/70' : ''}">
            <div class="text-2xl font-bold">${n}</div>
            <div class="text-xs text-teal-100 mt-0.5">${label}</div>
        </button>`;

    container.innerHTML = `
        <div class="min-h-screen bg-slate-50 p-4 md:p-6">
            <div class="max-w-6xl mx-auto">
                <div class="bg-gradient-to-r from-teal-700 to-teal-600 rounded-2xl p-6 mb-5 text-white shadow-lg role-header">
                    <div class="flex items-start justify-between gap-4 flex-wrap">
                        <div class="flex items-center gap-4">
                            <img src="./logo.png" alt="" class="h-12">
                            <div>
                                <div class="text-xs font-bold uppercase tracking-widest text-teal-200 mb-1">Clinical Supervisor</div>
                                <h1 class="text-2xl font-bold">Supervisor Overview</h1>
                                <p class="text-teal-100 text-sm mt-1">${total ? `You are supervising ${total} QIP project${total !== 1 ? 's' : ''}` : 'No trainees have shared a QIP with you yet.'}</p>
                            </div>
                        </div>
                        <div class="flex items-center gap-2">
                            <span class="text-[11px] text-teal-100">${refreshedLabel(opts)}</span>
                            <button onclick="window.refreshRoleOverview('supervisor')" ${opts.refreshing ? 'disabled' : ''} class="bg-white/15 hover:bg-white/25 text-white text-xs font-bold px-3 py-2 rounded-lg flex items-center gap-1.5 disabled:opacity-50" title="Reload the latest data">
                                <i data-lucide="refresh-cw" class="w-3.5 h-3.5 ${opts.refreshing ? 'animate-spin' : ''}"></i> Refresh
                            </button>
                        </div>
                    </div>
                    ${total ? `
                    <div class="mt-5 grid grid-cols-2 sm:grid-cols-5 gap-3 role-stats">
                        ${stat(askedCount, 'Review asked for', 'asked')}
                        ${stat(total, 'Total projects', 'all')}
                        ${stat(pendingCount, 'Not signed off', 'pending')}
                        ${stat(signedOffCount, 'Signed off', 'signed')}
                        ${stat(stalledCount, `Stalled ${STALLED_DAYS}+ days`, 'attention')}
                    </div>` : ''}
                </div>

                ${typeof window.emailVerifyBannerHtml === 'function' ? window.emailVerifyBannerHtml() : ''}
                ${total ? `
                <div class="bg-white rounded-2xl border border-slate-200 p-3 mb-4 flex flex-col md:flex-row gap-3 md:items-center">
                    <div class="relative flex-1">
                        <i data-lucide="search" class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"></i>
                        <input type="search" value="${escapeHtml(supView.q)}" oninput="window.supSetSearch(this.value)" placeholder="Search by project title or trainee…" aria-label="Search supervised projects"
                            class="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-300">
                    </div>
                    <div class="flex flex-wrap gap-1.5 role-filters" role="group" aria-label="Filter projects">
                        ${SUP_FILTERS.map(f => `<button type="button" aria-pressed="${supView.filter === f.key}" onclick="window.supSetFilter('${f.key}')" class="px-3 py-1.5 rounded-lg text-xs font-bold border ${supView.filter === f.key ? 'bg-teal-600 text-white border-teal-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}">${f.label}</button>`).join('')}
                    </div>
                    <select onchange="window.supSetSort(this.value)" aria-label="Sort projects" class="border border-slate-200 rounded-lg text-sm px-2 py-2 bg-white">
                        ${[['pending', 'Review asked for, then not signed off'], ['recent', 'Most recently active'], ['readiness-desc', 'Readiness: high to low'], ['title', 'Title A–Z'], ['trainee', 'Trainee A–Z']]
                            .map(([k, l]) => `<option value="${k}" ${supView.sort === k ? 'selected' : ''}>${l}</option>`).join('')}
                    </select>
                </div>
                <p id="sup-visible-count" class="text-xs text-slate-500 mb-2" aria-live="polite"></p>` : ''}

                <div id="sup-cards" class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4"></div>

                <div class="mt-6 text-center">
                    <button onclick="window.returnToProjects()" class="text-slate-500 hover:text-slate-700 text-sm underline">Switch to my own projects</button>
                </div>
            </div>
        </div>
    `;
    renderSupCards();
    if (typeof lucide !== 'undefined') lucide.createIcons({ nodes: [container] });
}

function rerenderSup() {
    if (supLast.container) renderSupervisorOverview(supLast.container, supLast.projects, supLast.opts);
}
window.supSetSearch = function(v) { supView.q = v || ''; renderSupCards(); };
window.supSetFilter = function(f) { supView.filter = f; rerenderSup(); };
window.supSetSort = function(s) { supView.sort = s; renderSupCards(); };
window.supResetFilters = function() { supView.q = ''; supView.filter = 'all'; rerenderSup(); };

// After a revoke the record keeps who withdrew the sign-off (their account
// email) and when, with signedOff false and no signer's name.
function withdrawnLine(a) {
    if (!a || a.signedOff || !a.signedOffDate || !a.signedOffByEmail) return '';
    return `Sign-off withdrawn by ${escapeHtml(a.signedOffByEmail)} on ${escapeHtml(a.signedOffDate)}.`;
}

// ─── SLO 11 tab ──────────────────────────────────────────────────────────────
// Three audiences share this tab:
//   - the reviewing Clinical/Educational Supervisor (state.isSupervisorViewing):
//     can comment, sign off and revoke;
//   - the trainee on their own project: sees the supervisor's comments and
//     sign-off status read-only (a trainee cannot sign off their own QIP);
//   - anyone else browsing read-only (QIP Lead, share link): read-only.
function supervisorAtAGlance(d) {
    const r = computeReadiness(d);
    const missing = r.criteria.filter(c => !c.met && c.label !== 'Supervisor Signed Off').map(c => c.label);
    const last = lastActivityDate(d);
    return `
        <div class="bg-white p-4 md:p-5 rounded-xl shadow-sm border border-slate-200 mb-5">
            <div class="flex items-start justify-between gap-3 flex-wrap mb-3">
                <h3 class="font-bold text-slate-800 flex items-center gap-2"><i data-lucide="gauge" class="w-4 h-4 text-teal-600"></i> At a glance</h3>
                <div class="flex flex-wrap gap-2">
                    <button onclick="window.router('data')" class="text-xs font-bold px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center gap-1"><i data-lucide="line-chart" class="w-3.5 h-3.5"></i> Charts</button>
                    <button onclick="window.router('pdsa')" class="text-xs font-bold px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center gap-1"><i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i> PDSA cycles</button>
                    <button onclick="window.router('full')" class="text-xs font-bold px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center gap-1"><i data-lucide="file-text" class="w-3.5 h-3.5"></i> Whole project</button>
                    <button onclick="document.getElementById('slo11-signoff')?.scrollIntoView({ behavior: (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'), block: 'start' })" class="text-xs font-bold px-3 py-1.5 rounded-lg bg-teal-600 text-white hover:bg-teal-700 flex items-center gap-1"><i data-lucide="arrow-down" class="w-3.5 h-3.5"></i> Jump to sign-off</button>
                </div>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                <div class="bg-slate-50 rounded-lg p-3"><div class="text-xl font-bold text-slate-800">${r.percent}%</div><div class="text-[11px] text-slate-500">Portfolio readiness</div></div>
                <div class="bg-slate-50 rounded-lg p-3"><div class="text-xl font-bold text-slate-800">${(d.pdsa || []).length}</div><div class="text-[11px] text-slate-500">PDSA cycles</div></div>
                <div class="bg-slate-50 rounded-lg p-3"><div class="text-xl font-bold text-slate-800">${allMeasurePoints(d).length}</div><div class="text-[11px] text-slate-500">Data points</div></div>
                <div class="bg-slate-50 rounded-lg p-3"><div class="text-sm font-bold text-slate-800 mt-1">${escapeHtml(activityLabel(last ? last.toISOString() : ''))}</div><div class="text-[11px] text-slate-500">Last activity</div></div>
            </div>
            ${missing.length ? `<p class="text-xs text-slate-500 mt-3"><strong class="text-slate-600">Not yet evidenced:</strong> ${missing.map(escapeHtml).join(' · ')}</p>`
                : `<p class="text-xs text-emerald-700 mt-3 font-semibold">All readiness criteria are evidenced.</p>`}
        </div>`;
}

export function renderSupervisorDashboard() {
    const container = document.getElementById('view-supervisor');
    if (!container) return;

    const projectData = state.projectData;
    if (!projectData) return;
    if (!projectData.assessment) projectData.assessment = {};
    const assessment = projectData.assessment;
    ['supervisorComments', 'signedOffBy', 'signedOffByUid', 'signedOffByEmail', 'signedOffGmc', 'signedOffDate', 'lastSupervisorActivityAt', 'traineeSeenAt']
        .forEach(k => { if (assessment[k] === undefined || assessment[k] === null) assessment[k] = ''; });
    if (assessment.signedOff === undefined) assessment.signedOff = false;

    const isSupervisor = !!state.isSupervisorViewing;
    const isOwner = !state.isReadOnly && !isSupervisor;

    // Trainee opening their own tab — if the supervisor has left new comments or
    // changed sign-off status since they last looked, show a banner and mark it
    // seen so the sidebar badge clears.
    const hasUnseenSupervisorActivity = isOwner
        && assessment.lastSupervisorActivityAt
        && assessment.lastSupervisorActivityAt > assessment.traineeSeenAt;
    if (hasUnseenSupervisorActivity) {
        assessment.traineeSeenAt = new Date().toISOString();
        if (window.saveData) window.saveData(true); // bookkeeping, not an Undo step
    }
    if (window.updateSupervisorNavBadge) window.updateSupervisorNavBadge();

    const title = projectData.meta?.title || 'Trainee QIP';
    const reviewingBanner = isSupervisor ? `
        <div class="bg-gradient-to-r from-teal-700 to-teal-600 text-white px-5 py-4 rounded-xl mb-5 flex flex-col sm:flex-row items-start sm:items-center gap-3">
            <div class="flex items-center gap-3 flex-1">
                <div class="w-9 h-9 bg-white/20 rounded-lg flex items-center justify-center flex-shrink-0">
                    <i data-lucide="user-check" class="w-5 h-5"></i>
                </div>
                <div>
                    <div class="font-bold text-base">Supervisor Review Mode</div>
                    <div class="text-teal-200 text-xs mt-0.5">You are reviewing: <strong class="text-white">${escapeHtml(title)}</strong></div>
                </div>
            </div>
            <button onclick="window.exitReadOnlyReview()" class="flex items-center gap-2 bg-white/20 hover:bg-white/30 text-white text-sm font-bold px-4 py-2 rounded-lg transition-colors whitespace-nowrap">
                <i data-lucide="arrow-left" class="w-4 h-4"></i> Back to Supervisor Overview
            </button>
        </div>` : '';

    const traineeActivityBanner = hasUnseenSupervisorActivity ? `
        <div class="bg-amber-50 border border-amber-200 text-amber-800 px-5 py-3 rounded-xl mb-5 flex items-center gap-3 text-sm">
            <i data-lucide="bell" class="w-5 h-5 flex-shrink-0"></i>
            <span>Your supervisor has left new comments or updated the sign-off status on this project since you last checked.</span>
        </div>` : '';

    const withdrawn = withdrawnLine(assessment);
    const signedOffLine = assessment.signedOff
        ? `Signed off by ${escapeHtml(assessment.signedOffBy || 'supervisor')}${assessment.signedOffGmc ? ' (GMC ' + escapeHtml(assessment.signedOffGmc) + ')' : ''}${assessment.signedOffDate ? ' on ' + escapeHtml(assessment.signedOffDate) : ''}`
            + signOffTrustHtml(projectData)
        : '';

    const asked = reviewRequest(projectData);
    let reviewSection;
    if (isSupervisor) {
        const accountEmail = state.currentUser ? escapeHtml(state.currentUser.email || 'this account') : 'Not signed in';
        reviewSection = `
            <div class="mb-6 p-4 bg-blue-50 border border-blue-200 rounded" data-readonly-allow>
                <h3 class="font-bold text-blue-800 mb-3">Your review</h3>
                ${asked && asked.waiting ? `
                <div id="review-asked" class="bg-purple-50 border border-purple-200 rounded-lg p-3 mb-3 text-sm text-slate-800">
                    <p class="font-bold">The trainee asked for your review on ${escapeHtml(formatUkDate(asked.at))}.</p>
                    ${asked.note ? `<p class="mt-1 break-words whitespace-pre-line">${escapeHtml(asked.note)}</p>` : ''}
                    <p class="mt-1 text-xs text-slate-600">Saving comments or recording a sign-off answers the request.</p>
                </div>` : ''}
                <label for="sup-comments" class="sr-only">Supervisor comments</label>
                <textarea id="sup-comments" class="w-full border border-slate-300 rounded p-3 mb-3 text-sm md:text-base" rows="4" oninput="window.keepSupervisorDraft(this.value)" placeholder="Supervisor comments regarding progress against the 2025 curriculum requirements...">${escapeHtml(supervisorCommentDraft() ?? assessment.supervisorComments)}</textarea>
                ${supervisorCommentDraft() != null && supervisorCommentDraft() !== (assessment.supervisorComments || '') ? '<p class="text-xs text-amber-700 font-medium -mt-2 mb-3">These comments are not saved yet. Press Save Comments to keep them.</p>' : ''}
                <button onclick="window.saveSupervisorComments()" class="bg-blue-600 text-white px-4 py-2 rounded font-bold hover:bg-blue-700 w-full md:w-auto mb-6">Save Comments</button>

                <div class="border-t border-blue-200 pt-6">
                    ${withdrawn ? `<p class="text-sm text-slate-700 mb-3">${withdrawn}</p>` : ''}
                    ${assessment.signedOff ?
                        `<div class="bg-emerald-100 text-emerald-800 p-4 rounded flex flex-col md:flex-row items-start md:items-center gap-3 font-bold">
                            <i data-lucide="check-circle" class="w-6 h-6 shrink-0"></i>
                            <span>${signedOffLine}</span>
                            <button onclick="window.revokeSignOff()" class="mt-2 md:mt-0 md:ml-auto text-sm bg-red-100 text-red-700 px-3 py-1 rounded hover:bg-red-200 w-full md:w-auto">Revoke Sign-off</button>
                        </div>` :
                        `<div class="grid grid-cols-1 md:grid-cols-2 gap-3 mb-2">
                             <div>
                                 <label for="sup-name" class="block text-sm font-medium text-slate-700 mb-1">Your name, as it will appear on the sign-off</label>
                                 <input type="text" id="sup-name" maxlength="200" autocomplete="name" value="${escapeHtml(state.currentUser?.displayName || '')}" class="w-full border border-slate-300 rounded p-2 text-sm md:text-base" placeholder="Dr Jane Smith">
                             </div>
                             <div>
                                 <label for="sup-gmc" class="block text-sm font-medium text-slate-700 mb-1">GMC number <span class="font-normal text-slate-500">(optional)</span></label>
                                 <input type="text" id="sup-gmc" inputmode="numeric" maxlength="7" class="w-full border border-slate-300 rounded p-2 text-sm md:text-base" placeholder="7 digits">
                             </div>
                         </div>
                         <p class="mb-3 text-xs text-slate-600">Signed in as <strong class="text-slate-700">${accountEmail}</strong>. The sign-off is recorded against this account and logged for audit.</p>
                         <button onclick="window.signOffProject()" class="bg-emerald-600 text-white px-4 py-2 rounded font-bold hover:bg-emerald-700 w-full md:w-auto">Record Sign-off</button>`
                    }
                </div>
            </div>`;
    } else {
        const comments = assessment.supervisorComments
            ? `<div class="bg-white border border-slate-200 rounded p-3 text-sm text-slate-700 whitespace-pre-line">${escapeHtml(assessment.supervisorComments)}</div>`
            : `<p class="text-sm text-slate-400 italic">No supervisor comments yet.</p>`;
        const supervisors = (projectData.supervisors || []).map(x => String((x && x.email) || x || '')).filter(Boolean);
        const status = assessment.signedOff
            ? `<div class="bg-emerald-100 text-emerald-800 p-4 rounded flex items-center gap-3 font-bold"><i data-lucide="check-circle" class="w-6 h-6 shrink-0"></i><span>${signedOffLine}</span></div>`
            : `<div class="bg-amber-50 border border-amber-200 text-amber-800 p-4 rounded text-sm flex items-start gap-3">
                    <i data-lucide="clock" class="w-5 h-5 shrink-0 mt-0.5"></i>
                    <div class="min-w-0 break-words"><strong>Not yet signed off.</strong> ${withdrawn ? withdrawn + ' ' : ''}${isOwner
                        ? (supervisors.length
                            ? `Waiting for <strong>${supervisors.map(escapeHtml).join(', ')}</strong> to review it. They sign in to QIP Assist with that email to comment and sign off. They can see it at any time; ask for a review when you are ready for one.`
                            : 'Your supervisor signs off from their own account. Add their email in the <strong>Your supervisors</strong> box below, then they can review this form and sign off.')
                        : 'Only the trainee\'s named Clinical or Educational Supervisor can sign off this project.'}</div>
               </div>`;
        reviewSection = `
            <div class="mb-6 p-4 bg-blue-50 border border-blue-200 rounded">
                <h3 class="font-bold text-blue-800 mb-3">Supervisor Review</h3>
                ${comments}
                <div class="border-t border-blue-200 pt-4 mt-4">${status}</div>
                ${isOwner && supervisors.length && !assessment.signedOff ? reviewRequestBox(projectData, supervisors, asked) : ''}
                ${isOwner ? '<div id="slo11-supervisors" class="border-t border-blue-200 pt-4 mt-4"></div>' : ''}
            </div>`;
    }

    container.innerHTML = reviewingBanner + traineeActivityBanner + (isSupervisor ? supervisorAtAGlance(projectData) : '') + (isOwner ? signOffIndex(projectData, signedOffLine) : '') + `
        <div id="emqiat-form-container"></div>

        <div id="slo11-signoff" class="bg-white p-4 md:p-6 rounded-xl shadow-sm border border-slate-200 mb-6 scroll-mt-24">
            <h2 class="text-xl md:text-2xl font-bold text-slate-800 mb-1">SLO 11 Supervisor Review &amp; Sign-off</h2>
            <p class="text-slate-600 mb-6 text-sm md:text-base">${isSupervisor
                ? 'Read the EM QIAT above, leave any comments, then sign off here when you are satisfied. The formal record is the EM QIAT on risr/advance.'
                : isOwner
                    ? 'Your Educational or Clinical Supervisor reviews the EM QIAT above and signs off here before your ARCP.'
                    : 'The trainee\'s Educational or Clinical Supervisor reviews the EM QIAT above and signs off here.'}</p>
            ${reviewSection}
        </div>

        ${isOwner ? '<div id="qip-lead-panel" class="mt-4"></div>' : ''}
    `;
    if (typeof lucide !== 'undefined') lucide.createIcons();

    // The real EM QIAT form — editable for the trainee, read-only for everyone else.
    const emqiatContainer = document.getElementById('emqiat-form-container');
    if (emqiatContainer) renderEMQIATForm(emqiatContainer, { readOnly: !isOwner });

    if (isOwner) renderSignOffSupervisors();

    // The QIP Lead management panel manages the trainee's own invites, so it is
    // only shown on the trainee's own project.
    if (isOwner && typeof window.renderQIPLeadPanelFn === 'function') {
        window.renderQIPLeadPanelFn();
    }
}

// "Ask for a review", for the trainee. The request shows in the supervisor's
// overview; the app sends no email, so it offers a ready-made one.
function reviewRequestBox(d, supervisors, asked) {
    const who = supervisors.length > 1 ? 'your supervisors' : 'your supervisor';
    if (asked && asked.waiting) {
        const subject = `QIP review: ${d.meta?.title || 'Untitled QIP'}`;
        const body = `Hello,\n\nPlease could you review my QIP, "${d.meta?.title || 'Untitled QIP'}", in QIP Assist?\n\n${asked.note ? asked.note + '\n\n' : ''}Sign in at ${location.origin} with this email address and open the Supervisor Overview.\n\nThank you.`;
        const mail = `mailto:${supervisors.map(encodeURIComponent).join(',')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
        return `
            <div id="review-request" class="bg-purple-50 border border-purple-200 rounded-lg p-4 mt-3 text-sm text-slate-800">
                <p class="font-bold">You asked for a review on ${escapeHtml(formatUkDate(asked.at))}.</p>
                ${asked.note ? `<p class="mt-1 break-words whitespace-pre-line">${escapeHtml(asked.note)}</p>` : ''}
                <p class="mt-1 text-slate-600">${supervisors.length > 1 ? 'They' : 'Your supervisor'} will see this on signing in to QIP Assist. The app sends no email, so let them know yourself.</p>
                <div class="flex flex-wrap gap-2 mt-3">
                    <a href="${escapeHtml(mail)}" class="bg-rcem-purple text-white px-4 py-2 rounded-lg text-sm font-bold hover:bg-indigo-800 inline-flex items-center gap-2"><i data-lucide="mail" class="w-4 h-4"></i> Write them an email</a>
                    <button type="button" onclick="window.withdrawReviewRequest()" class="bg-white border border-slate-300 text-slate-700 px-4 py-2 rounded-lg text-sm font-bold hover:bg-slate-50">Withdraw the request</button>
                </div>
            </div>`;
    }
    return `
        <div id="review-request" class="bg-white border border-slate-200 rounded-lg p-4 mt-3">
            <label for="review-note" class="block text-sm font-bold text-slate-800 mb-1">Ask ${who} for a review</label>
            <p class="text-xs text-slate-600 mb-2">${asked ? `Your last request, on ${escapeHtml(formatUkDate(asked.at))}, has been answered. ` : ''}Say what you would like them to look at (optional). No patient details.</p>
            <textarea id="review-note" rows="2" maxlength="500" class="w-full border border-slate-300 rounded-lg p-2 text-sm mb-2" placeholder="e.g. Is my aim specific enough before I start the baseline?"></textarea>
            <button type="button" id="review-ask-btn" onclick="window.askForReview()" class="bg-rcem-purple text-white px-4 py-2 rounded-lg text-sm font-bold hover:bg-indigo-800 inline-flex items-center gap-2"><i data-lucide="hand" class="w-4 h-4"></i> Ask for a review</button>
        </div>`;
}

let reviewSaving = false; // a double tap must not send it twice
async function changeReviewRequest(note, done) {
    if (reviewSaving) return;
    reviewSaving = true;
    try {
        if (!(await window.saveReviewRequest(note))) return;
        renderSupervisorDashboard();
        document.getElementById('review-request')?.scrollIntoView({ block: 'center' });
        if (!state.isDemoMode) showToast(done, 'success');
    } finally { reviewSaving = false; }
}
window.askForReview = () => changeReviewRequest(document.getElementById('review-note')?.value || '', 'Review asked for. The app sends no email, so let your supervisor know.');
window.withdrawReviewRequest = () => changeReviewRequest(null, 'Request withdrawn.');

// Where things stand, and a way down this long page, for the trainee.
function signOffIndex(data, signedOffLine) {
    const check = assessEmqiat(data);
    const supervisors = (data.supervisors || []).length;
    const status = signedOffLine || `Not signed off yet. ${supervisors ? `${supervisors} supervisor${supervisors > 1 ? 's' : ''} added.` : 'No supervisor added.'} EM QIAT: ${check.strong} of ${check.total} answers strong.`;
    const links = [['pdp', '1. Development plan'], ['qiEducationInvolvement', '2. QI education'], ['involvedInProject', '3. Your project'], ['qiJourney', '4. Learning'], ['curriculum', 'Curriculum']];
    const cls = 'text-sm font-semibold px-3 py-2 rounded-lg border border-slate-200 bg-white text-indigo-700 hover:border-rcem-purple';
    return `
        <nav aria-label="On this page" class="bg-slate-50 border border-slate-200 rounded-xl p-4 mb-5">
            <p id="signoff-status" class="text-sm font-bold ${signedOffLine ? 'text-emerald-800' : 'text-slate-800'} mb-3">${status}</p>
            <div class="flex flex-wrap gap-2 keep-row">
                ${links.map(([key, label]) => `<button type="button" onclick="window.jumpToEmqiat('${key}')" class="${cls}">${label}</button>`).join('')}
                <button type="button" onclick="document.getElementById('slo11-signoff')?.scrollIntoView({ behavior: (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'), block: 'start' })" class="${cls}">Supervisor and sign-off</button>
            </div>
        </nav>`;
}

// "Your supervisors" box on the trainee's own SLO 11 Sign-off page: the same
// list as Settings → Project access, so a trainee can add the supervisor who
// will sign off without hunting through Settings. Does nothing when the box
// isn't on screen.
export function renderSignOffSupervisors() {
    const box = document.getElementById('slo11-supervisors');
    if (!box) return;
    const supervisors = state.projectData?.supervisors || [];
    const list = supervisors.length === 0
        ? '<p class="text-xs text-slate-500 italic">No supervisor added yet.</p>'
        : supervisors.map((s, i) => `
            <div class="flex items-center justify-between bg-white border border-teal-100 rounded-lg px-3 py-1.5">
                <span class="text-sm text-slate-700 font-medium break-all">${escapeHtml(String(s.email || s))}</span>
                <button onclick="window.removeSettingsSupervisor(${i})" class="text-slate-400 hover:text-red-500 ml-2 p-1" title="Remove" aria-label="Remove ${escapeHtml(String(s.email || s))}">
                    <i data-lucide="x" class="w-4 h-4"></i>
                </button>
            </div>`).join('');
    box.innerHTML = `
        <h4 class="font-bold text-blue-800 mb-1 flex items-center gap-2"><i data-lucide="user-plus" class="w-4 h-4"></i> Your supervisors</h4>
        <p class="text-xs text-slate-600 mb-3">Add your Clinical or Educational Supervisor's email. They see this project and can sign it off when they sign in to QIP Assist with that email. No email is sent, so let them know.</p>
        <div class="flex flex-col sm:flex-row gap-2 mb-3">
            <label for="slo11-supervisor-email" class="sr-only">Supervisor's email</label>
            <input id="slo11-supervisor-email" type="email" placeholder="supervisor@nhs.net" onkeydown="if(event.key==='Enter'){event.preventDefault();window.addSupervisorFromSignOff();}"
                class="flex-1 border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-300"/>
            <button onclick="window.addSupervisorFromSignOff()" class="bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 rounded-lg text-sm font-bold flex items-center justify-center gap-1">
                <i data-lucide="plus" class="w-4 h-4"></i> Add supervisor
            </button>
        </div>
        <div class="space-y-1">${list}</div>`;
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

// Who signed, whether their supervisor role was approved, and whether the
// project has changed since (signoff-trust.js). Shown under "Signed off by".
function signOffTrustHtml(d) {
    const notes = signOffTrustNotes(d);
    if (!notes.length) return '';
    return `<span class="block text-xs font-normal mt-1" data-signoff-trust>${notes.map(n => {
        const warn = /^Not an approved|changed since/.test(n);
        return `<span class="${warn ? 'text-amber-900 font-semibold' : ''}">${escapeHtml(n)}</span>`;
    }).join(' · ')}</span>`;
}

// Persists the SLO 11 assessment via the dedicated assessment-only write path,
// so a reviewing supervisor never writes the rest of the trainee's project.
// Resolves true only when the save went through. If it was refused (signed out,
// access removed, comments too long...) the screen goes back to what is saved,
// so it never shows a sign-off or comments that are not in the database.
// Comments typed but not yet saved, kept while the supervisor looks at other
// pages of the same project (tapping "Charts" used to wipe them).
function supervisorCommentDraft() {
    const d = state._supCommentDraft;
    return d && d.projectId === state.currentProjectId && d.ownerUid === state.supervisorTargetUid ? d.text : null;
}
window.keepSupervisorDraft = (text) => {
    state._supCommentDraft = { projectId: state.currentProjectId, ownerUid: state.supervisorTargetUid, text };
};
const clearSupervisorDraft = () => { state._supCommentDraft = null; };

// `keys`: the assessment fields this action changes (only those are written).
async function persistAssessment(before, keys) {
    if (state.projectData && state.projectData.assessment) {
        state.projectData.assessment.lastSupervisorActivityAt = isoAfter(state.projectData.reviewRequest?.at);
    }
    const ok = await window.saveSupervisorAssessment([...keys, 'lastSupervisorActivityAt']);
    if (!ok && before && state.projectData) {
        const typed = document.getElementById('sup-comments')?.value;
        state.projectData.assessment = JSON.parse(before);
        // Someone else changed it first: show their version, keep what was typed.
        if (state._supConflictServer) {
            const srv = state._supConflictServer;
            state._supConflictServer = null;
            Object.keys(srv).forEach(k => { if (srv[k] !== null) state.projectData.assessment[k] = srv[k]; });
            window.rememberSupervisorBase && window.rememberSupervisorBase(state.projectData.assessment);
            if (typed && typed !== (srv.supervisorComments || '')) window.keepSupervisorDraft(typed);
            renderSupervisorDashboard();
        }
    }
    return !!ok;
}
const SIGNOFF_FIELDS = ['signedOff', 'signedOffBy', 'signedOffByUid', 'signedOffByEmail', 'signedOffGmc', 'signedOffDate', 'signedOffByApproved', 'signedOffContent'];
const assessmentCopy = () => JSON.stringify((state.projectData && state.projectData.assessment) || {});

function requireSupervisor() {
    if (!state.isSupervisorViewing) {
        showToast('Only the trainee\'s supervisor can do this, from their own account.', 'error');
        return false;
    }
    return true;
}

window.saveSupervisorComments = async () => {
    if (!requireSupervisor()) return;
    const comments = document.getElementById('sup-comments')?.value || '';
    if (comments.length > 20000) {
        showToast(`Comments are too long to save (${comments.length.toLocaleString('en-GB')} characters; the limit is 20,000). Please shorten them.`, 'error');
        return;
    }
    const before = assessmentCopy();
    state.projectData.assessment.supervisorComments = comments;
    if (!(await persistAssessment(before, ['supervisorComments']))) return;
    clearSupervisorDraft();
    if (state.isDemoMode) return; // the demo has already said nothing is saved
    showToast('Supervisor comments saved.', 'success');
};

// Sign-off is tied to the reviewer's authenticated account (name/email from
// state.currentUser) rather than a free-typed name.
window.signOffProject = () => {
    if (!requireSupervisor()) return;
    if (!state.currentUser) {
        showToast('You must be signed in to sign off this project.', 'error');
        return;
    }
    const gmc = (document.getElementById('sup-gmc')?.value || '').trim();
    if (gmc && !/^\d{7}$/.test(gmc)) {
        showToast('A GMC number is 7 digits — please check it or leave it blank.', 'error');
        return;
    }
    const nameEl = document.getElementById('sup-name');
    const identity = (nameEl ? nameEl.value : state.currentUser.displayName || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!/\p{L}{2}/u.test(identity) || identity.includes('@')) {
        showToast('Please enter your full name. It appears on the sign-off.', 'error');
        nameEl?.focus();
        return;
    }
    // Keep any comments typed but not yet saved.
    const typed = document.getElementById('sup-comments');
    if (typed && typed.value.length > 20000) {
        showToast('Your comments are over the 20,000 character limit. Please shorten them before signing off.', 'error');
        return;
    }
    const before = assessmentCopy();
    if (typed) { state.projectData.assessment.supervisorComments = typed.value; window.keepSupervisorDraft(typed.value); }
    window.showConfirmDialog(
        `Signing off as ${identity}${gmc ? ' (GMC ' + gmc + ')' : ''}. This records your sign-off in QIP Assist. The formal record is the EM QIAT on risr/advance. It can be revoked, and it is logged against your account.`,
        async () => {
            const a = state.projectData.assessment;
            // Recorded with the sign-off so others can see whether the signer's
            // supervisor role was approved, and whether the work changed since.
            let approved = false;
            if (!state.isDemoMode) {
                const req = await getMyRoleRequest(db, state.currentUser.uid, 'supervisor');
                approved = !!(req && req.status === 'approved');
            }
            a.signedOff = true;
            a.signedOffBy = identity;
            a.signedOffByUid = state.currentUser.uid || '';
            a.signedOffByEmail = state.currentUser.email || '';
            a.signedOffGmc = gmc;
            a.signedOffDate = new Date().toLocaleDateString('en-GB');
            a.signedOffByApproved = approved;
            a.signedOffContent = projectFingerprint(state.projectData);
            if (!(await persistAssessment(before, [...SIGNOFF_FIELDS, ...(typed ? ['supervisorComments'] : [])]))) { renderSupervisorDashboard(); return; }
            logProjectAccessEvent(db, {
                viewerUid: state.currentUser.uid,
                viewerEmail: state.currentUser.email,
                viaRole: 'supervisor',
                ownerUid: state.supervisorTargetUid,
                projectId: state.currentProjectId,
                projectTitle: state.projectData.meta?.title || 'Untitled QIP',
                action: 'signed_off'
            });
            clearSupervisorDraft();
            if (window.rememberAccountName) window.rememberAccountName(identity);
            renderSupervisorDashboard();
            if (state.isDemoMode) return; // the demo has already said nothing is saved
            showToast('Sign-off recorded in QIP Assist. The formal record is the EM QIAT on risr/advance.', 'success');
        },
        'Confirm Sign-off',
        'Record Sign-off'
    );
};

window.revokeSignOff = () => {
    if (!requireSupervisor()) return;
    window.showConfirmDialog(
        'Revoke this supervisor sign-off? The project goes back to unsigned, and the trainee will see your email address and today\'s date as the person who withdrew it.',
        async () => {
            const before = assessmentCopy();
            const a = state.projectData.assessment;
            a.signedOff = false;
            // No name, so nothing can read this as a sign-off; the account and
            // date say who withdrew it and when (see withdrawnLine).
            a.signedOffBy = '';
            a.signedOffByUid = state.currentUser?.uid || '';
            a.signedOffByEmail = state.currentUser?.email || '';
            a.signedOffGmc = '';
            a.signedOffDate = new Date().toLocaleDateString('en-GB');
            a.signedOffByApproved = false;
            a.signedOffContent = '';
            if (!(await persistAssessment(before, SIGNOFF_FIELDS))) { renderSupervisorDashboard(); return; }
            if (state.currentUser) {
                logProjectAccessEvent(db, {
                    viewerUid: state.currentUser.uid,
                    viewerEmail: state.currentUser.email,
                    viaRole: 'supervisor',
                    ownerUid: state.supervisorTargetUid,
                    projectId: state.currentProjectId,
                    projectTitle: state.projectData.meta?.title || 'Untitled QIP',
                    action: 'signoff_revoked'
                });
            }
            renderSupervisorDashboard();
            if (state.isDemoMode) return;
            showToast('Sign-off revoked.', 'info');
        },
        'Revoke',
        'Revoke Sign-off'
    );
};
