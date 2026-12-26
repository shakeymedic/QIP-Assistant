import { state, safeStorage, getDemoData } from "./state.js";
import { escapeHtml, jsArg, showToast, autoResizeTextarea, formatDate, projectAuthor } from "./utils.js";
import { 
    renderChart, deleteDataPoint, downloadCSVTemplate, renderTools, 
    setToolMode, renderFullViewChart, makeDraggable, chartMode, toolMode
} from "./charts.js";

// Import external modules to populate missing DOM elements
import { runFullAIAssessment, runSectionAI } from "./ai-review.js";
import { renderGreenCalculator, calculateCarbonSavings } from "./green-calculator.js";
import { renderSurveys } from "./surveys.js";
import { primaryChartData, computeReadiness, baselineMedian, formatUkDate, withUnit, chooseBaseline, todayLocalIso, pdsaDecision, medianChange, PDSA_DECISION_LABELS } from "./project-metrics.js";
import { renderDataTable, refreshEntryForm } from "./data-entry.js";
import { renderEMQIATForm, emqiatPlainText } from "./emqiat.js";
import { assessEmqiat } from "./emqiat-shared.js";
import { QI, DATA_STORY } from "./qi-constants.js";
import { STARTER_PROJECTS, applyStarterProject, starterCardHtml, OP_DEF_TEMPLATES } from "./idea-bank.js";
import { coachAim, coachHtml } from "./aim-coach.js";
import { nextStep, attentionItems } from "./next-step.js";
import { renderRaci, raciTableHTML, ensureRaci } from "./raci.js";
import { stakeholderQuadrant, layoutStakeholders, fishboneSVG, fishboneProblem, ganttSummaryHTML, processFlowHTML } from "./diagrams.js";

// ==========================================
// 1. MAIN ROUTER & NAVIGATION
// ==========================================

export function renderAll(view) {
    updateNavigationUI(view);
    
    switch(view) {
        case 'projects': break;
        case 'intro': break;  // static HTML, no JS render needed
        case 'dashboard': renderDashboard(); break;
        case 'checklist': 
            renderChecklist(); 
            break; 
        case 'team': renderTeam(); break;
        case 'charter': renderCharter(); break;
        case 'tools': renderTools(); break;
        case 'data': renderDataView(); break;       
        case 'results': renderResultsView(); break;
        case 'pdsa': renderPDSA(); break;
        case 'surveys': renderSurveys(); break;
        case 'stakeholders': renderStakeholders(); break;
        case 'gantt': renderGantt(); break;
        case 'action-plan': renderActionPlan(); break;
        case 'green': 
            if (typeof renderGreenCalculator === 'function') renderGreenCalculator(); 
            break;         
        case 'aireview': renderAIReview(); break;
        case 'full': renderFullProject(); break;    
        case 'publish': renderPublish(); break;     
        default: renderDashboard();
    }

    if (typeof lucide !== 'undefined') lucide.createIcons();
}

export function updateNavigationUI(currentView) {
    // Grey out project nav items when no project is loaded
    // 'learn' intentionally excluded — always accessible regardless of project state
    const allProjectNavIds = ['dashboard', 'checklist', 'team', 'charter', 'tools', 'pdsa', 'data', 'results', 'publish', 'surveys', 'stakeholders', 'gantt', 'action-plan', 'supervisor', 'green', 'full'];
    const hasProject = !!state.projectData;
    allProjectNavIds.forEach(id => {
        const btn = document.getElementById(`nav-${id}`);
        if (!btn) return;
        if (hasProject) {
            btn.classList.remove('nav-btn-disabled');
            btn.removeAttribute('title');
            btn.removeAttribute('aria-disabled');
        } else {
            btn.classList.add('nav-btn-disabled');
            btn.title = 'Select a project first';
            btn.setAttribute('aria-disabled', 'true'); // dimmed, and now said so (E7)
        }
    });

    const navItems = ['checklist', 'team', 'tools', 'pdsa', 'data', 'publish', 'surveys'];
    navItems.forEach(id => {
        const btn = document.getElementById(`nav-${id}`);
        if(!btn) return;
        
        let status = '';
        const d = state.projectData;
        // No project open: the last project's ticks go too (E7).
        if (!d) { btn.querySelector('.status-badge')?.remove(); if (btn.dataset.baseLabel) btn.setAttribute('aria-label', btn.dataset.baseLabel); return; }
        
        if(id === 'checklist' && d.checklist && d.checklist.aim && d.checklist.problem_desc) status = '✓';
        else if(id === 'data' && primaryChartData(d).length >= QI.BASELINE_MIN) status = '✓';
        else if(id === 'pdsa' && d.pdsa && d.pdsa.length > 0) status = '✓';
        else if(id === 'team' && d.teamMembers && d.teamMembers.length > 0) status = '✓';
        else if(id === 'publish' && d.checklist && d.checklist.ethics) status = '✓';
        else if(id === 'tools' && d.drivers && (d.drivers.primary.length > 0 || d.drivers.changes.length > 0)) status = '✓';
        else if(id === 'surveys' && d.surveys && d.surveys.length > 0) status = '✓';
        
        const existingBadge = btn.querySelector('.status-badge');
        if(existingBadge) existingBadge.remove();

        if(status) {
            const badge = document.createElement('span');
            badge.className = 'status-badge ml-auto text-emerald-400 font-bold text-xs';
            badge.textContent = status;
            badge.setAttribute('aria-hidden', 'true');
            btn.appendChild(badge);
        }
        // The button's aria-label hides the tick from screen readers, so the
        // label says it instead.
        if (btn.hasAttribute('aria-label')) {
            if (!btn.dataset.baseLabel) btn.dataset.baseLabel = btn.getAttribute('aria-label');
            btn.setAttribute('aria-label', status ? `${btn.dataset.baseLabel}, done` : btn.dataset.baseLabel);
        }
    });

    // FRCEM domain progress chip
    const chip = document.getElementById('frcem-progress-chip');
    if (chip && state.projectData) {
        // The same count as Project readiness on the Dashboard.
        const { metCount: score, total, percent: pct } = computeReadiness(state.projectData);
        const chipColor = pct >= 75 ? 'bg-emerald-500' : pct >= 40 ? 'bg-amber-500' : 'bg-red-500';
        chip.innerHTML = `<button type="button" onclick="window.router('supervisor')" title="${score} of ${total} project elements in place. This checks they exist, not how good they are. Click to open the EM QIAT check." aria-label="${score} of ${total} in place: project elements. Open the EM QIAT check" class="w-full flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 transition-colors">
            <div class="flex-1 bg-white/15 rounded-full h-1.5"><div class="${chipColor} h-1.5 rounded-full transition-all" style="width:${pct}%"></div></div>
            <span class="text-[11px] font-semibold text-slate-300 whitespace-nowrap">${score} of ${total} in place</span>
        </button>`;
    } else if (chip) {
        chip.innerHTML = '';
    }
}

// ==========================================
// 2. DASHBOARD VIEW
// ==========================================

export function renderDashboard() {
    const d = state.projectData;
    if (!d) return;

    const headerTitle = document.getElementById('project-header-title');
    if(headerTitle) headerTitle.textContent = d.meta?.title || 'Untitled Project';

    const checks = d.checklist || {};
    const { metCount, total, percent: progress } = computeReadiness(d);
    const progressEl = document.getElementById('stat-progress');
    if(progressEl) {
        progressEl.innerHTML = `
            <div class="text-2xl font-bold text-slate-800">${metCount}<span class="text-base font-medium text-slate-500"> of ${total}</span></div>
            <div class="w-full bg-slate-200 rounded-full h-1.5 mt-1">
                <div class="bg-emerald-500 h-1.5 rounded-full transition-all" style="width: ${progress}%"></div>
            </div>
        `;
    }

    const statPdsa = document.getElementById('stat-pdsa');
    if(statPdsa) statPdsa.textContent = (d.pdsa || []).length;
    
    const statData = document.getElementById('stat-data');
    if(statData) statData.textContent = (d.chartData || []).length;
    
    const statDrivers = document.getElementById('stat-drivers');
    if(statDrivers) {
        const drivers = d.drivers || { primary: [], secondary: [], changes: [] };
        statDrivers.textContent = drivers.primary.length + drivers.secondary.length + drivers.changes.length;
    }

    const aimDisplay = document.getElementById('dash-aim-display');
    if(aimDisplay) {
        aimDisplay.innerHTML = checks.aim ? escapeHtml(checks.aim) : '<span class="text-slate-400">No aim defined yet. Go to Define & Measure to set your SMART aim.</span>';
    }

    const aimBadge = document.getElementById('aim-quality-badge');
    if(aimBadge && checks.aim) {
        // The same checks as the aim coach on Define & Measure, so the two agree.
        const notes = coachAim(checks.aim, { rotationEnd: d.meta?.rotationEnd, arcpDate: d.meta?.arcpDate, baselineCount: window.baselinePointCount() });
        const warns = notes.filter(x => x.level === 'warn' && !(d.assessment?.signedOff && /already passed/.test(x.text))).length;
        const draft = /\[[^\]]+\]/.test(checks.aim);
        const b = draft ? { text: 'Draft: replace the parts in [brackets]', color: 'bg-amber-100 text-amber-800' }
            : warns ? { text: `${warns} thing${warns === 1 ? '' : 's'} to check`, color: 'bg-amber-100 text-amber-800' }
            : { text: 'SMART ✓', color: 'bg-emerald-100 text-emerald-800' };
        aimBadge.innerHTML = `<button type="button" onclick="window.goToField('checklist', 'check-aim')" class="px-2 py-0.5 rounded-full text-xs font-bold ${b.color}" title="From the aim coach's wording checks. Use your own judgement, or ask your supervisor.">${b.text}</button>`;
    } else if (aimBadge) {
        aimBadge.innerHTML = '';
    }

    renderQICoachBanner();
    renderMiniChart();
    renderRecentActivity();
    updatePortfolioReadiness();
    renderARCPCountdown();

    // Pre-fill Quick-add date with today
    const qaDate = document.getElementById('quick-add-date');
    if (qaDate && !qaDate.value) {
        qaDate.value = todayLocalIso();
    }
    // Default the phase to Baseline until data exist, then to the phase of the latest point
    const qaPhase = document.getElementById('quick-add-phase');
    if (qaPhase) {
        const pts = primaryChartData(d);
        const last = pts.length ? pts[pts.length - 1] : null;
        const want = last && last.grade && [...qaPhase.options].some(o => o.value === last.grade) ? last.grade : 'Baseline';
        qaPhase.value = want;
    }
    // Clarify which measure Quick Add targets when a project has more than one
    const qaLabel = document.getElementById('quick-add-target-label');
    if (qaLabel) {
        const measures = Array.isArray(d.measures) ? d.measures : [];
        if (measures.length > 1) {
            const active = measures.find(m => m.id === d.activeMeasureId) || measures[0];
            qaLabel.textContent = `Adding to: ${active.name}`;
        } else {
            qaLabel.textContent = '';
        }
    }
    
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

function updatePortfolioReadiness() {
    // Same scoring the QIP Lead and Supervisor overviews show (project-metrics.js).
    const { criteria, metCount, percent, isHigher } = computeReadiness(state.projectData);
    // "Ready" must agree with the EM QIAT form the supervisor actually reviews,
    // so all key elements being present is not enough on its own.
    const qiat = assessEmqiat(state.projectData || {});
    const qiatAllStrong = qiat.strong === qiat.total;
    const missing = criteria.filter(cr => !cr.met && cr.label !== 'Supervisor Signed Off').length;
    const headline = missing ? `${missing} project element${missing === 1 ? '' : 's'} still to add`
        : !qiatAllStrong ? 'Key elements in place: now strengthen your EM QIAT answers'
        : percent < 100 ? 'Ready: the one step left is your supervisor\'s sign-off'
        : 'Ready for submission';

    const container = document.getElementById('readiness-content');
    if (container) {
        container.innerHTML = `
            <div class="flex items-center gap-4 mb-4">
                <div class="w-16 h-16 rounded-full flex-shrink-0 flex items-center justify-center font-black text-lg whitespace-nowrap ${percent === 100 && qiatAllStrong ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}">
                    ${metCount}/${criteria.length}
                </div>
                <div>
                    <div class="text-sm font-bold text-slate-800">${headline}</div>
                    <div class="text-xs text-slate-500">${metCount} of ${criteria.length} project elements in place${isHigher ? ' for Higher training' : ''}. ${qiat.started ? `EM QIAT: ${qiat.strong} of ${qiat.total} sections strong.` : 'EM QIAT form not started yet.'}</div>
                </div>
            </div>
            <div class="space-y-2">
                ${criteria.map(cr => `
                    <div class="flex items-center justify-between text-xs p-1 rounded hover:bg-slate-50">
                        <span class="${cr.met ? 'text-slate-600' : 'text-slate-400'}">${cr.label}</span>
                        <i data-lucide="${cr.met ? 'check-circle' : 'circle'}" class="w-4 h-4 ${cr.met ? 'text-emerald-500' : 'text-slate-300'}"></i>
                    </div>
                `).join('')}
            </div>
            ${emqiatReadinessLine()}
            ${percent < 100 || !qiatAllStrong ? `
                <div class="flex gap-2 mt-4">
                    <button onclick="window.openGoldenThreadValidator()" class="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 py-2 rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-2">
                        <i data-lucide="shield-check" class="w-4 h-4"></i> Golden Thread
                    </button>
                    <button onclick="window.router('supervisor')" class="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 py-2 rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-2">
                        <i data-lucide="clipboard-check" class="w-4 h-4"></i> EM QIAT check
                    </button>
                </div>
            ` : ''}
        `;
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }
}

// Link from the dashboard to the EM QIAT excellence check.
function emqiatReadinessLine() {
    const res = assessEmqiat(state.projectData || {});
    const all = res.strong === res.total;
    return `
        <button onclick="window.router('supervisor')"
            class="mt-4 w-full flex items-center gap-3 p-3 rounded-lg border text-left transition-colors ${all ? 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100' : 'border-indigo-200 bg-indigo-50 hover:bg-indigo-100'}">
            <i data-lucide="clipboard-check" class="w-5 h-5 ${all ? 'text-emerald-600' : 'text-indigo-600'} flex-shrink-0"></i>
            <span class="flex-1">
                <span class="block text-xs font-bold text-slate-800">${res.started ? `EM QIAT: ${res.strong} of ${res.total} sections strong` : 'EM QIAT form: not started'}</span>
                <span class="block text-[11px] text-slate-500">${all ? 'Ready to paste into risr/advance' : res.started ? 'See exactly what each answer still needs' : 'The annual form for your ARCP — fill it in on SLO 11 Sign-off once your project has something to say'}</span>
            </span>
            <i data-lucide="chevron-right" class="w-4 h-4 text-slate-400"></i>
        </button>`;
}

function renderARCPCountdown() {
    const display = document.getElementById('arcp-countdown-display');
    const input = document.getElementById('arcp-date-input');
    if (!display) return;

    const arcpDate = state.projectData?.meta?.arcpDate;
    if (input) input.value = arcpDate || '';
    const rotInput = document.getElementById('rotation-end-input');
    if (rotInput) rotInput.value = state.projectData?.meta?.rotationEnd || '';

    if (!arcpDate) {
        display.innerHTML = `<p class="text-xs text-slate-400">Set your ARCP date below to see your countdown.</p>`;
        return;
    }

    const today = new Date(); today.setHours(0,0,0,0);
    // Parse yyyy-mm-dd as a local date (new Date('yyyy-mm-dd') is UTC midnight).
    const [ay, am, ad] = String(arcpDate).split('-').map(Number);
    const target = (ay && am && ad) ? new Date(ay, am - 1, ad) : new Date(arcpDate);
    target.setHours(0,0,0,0);
    if (isNaN(target)) { display.innerHTML = `<p class="text-xs text-slate-400">Set your ARCP date below to see your countdown.</p>`; return; }
    const days = Math.round((target - today) / 86400000);

    let color, label, icon;
    if (days < 0) {
        color = 'text-slate-500'; label = `${Math.abs(days)} days ago`; icon = 'calendar-x';
    } else if (days <= 30) {
        color = 'text-red-600'; label = `${days} days`; icon = 'alarm-clock';
    } else if (days <= 90) {
        color = 'text-amber-600'; label = `${days} days`; icon = 'clock';
    } else {
        color = 'text-emerald-600'; label = `${days} days`; icon = 'calendar-check';
    }

    display.innerHTML = `
        <div class="flex items-center gap-3">
            <div class="text-3xl font-black ${color}">${days < 0 ? 'Past' : label}</div>
            <div class="text-xs text-slate-500">${days < 0 ? `ARCP was ${label}` : `until ARCP<br><span class="text-slate-400">${target.toLocaleDateString('en-GB')}</span>`}</div>
        </div>
        ${days >= 0 && days <= 30 ? '<p class="text-xs text-red-600 font-bold mt-1">Imminent — ensure portfolio is submission-ready!</p>' : ''}
        ${days > 30 && days <= 90 ? '<p class="text-xs text-amber-600 mt-1">Getting close — review your portfolio readiness score.</p>' : ''}
    `;
}

function renderQICoachBanner() {
    const banner = document.getElementById('qi-coach-banner');
    if (!banner) return;
    const d = state.projectData;
    // The coach and these notes speak to the project's owner, not a reviewer or visitor.
    if (state.isReadOnly || state.isSupervisorViewing) { banner.innerHTML = ''; return; }
    const a = d.assessment || {};
    const unseen = !!(a.lastSupervisorActivityAt && a.lastSupervisorActivityAt > (a.traineeSeenAt || ''));
    const noSupervisor = !a.signedOff && !(d.supervisors || []).length;
    const attention = attentionItems(d);
    const ns = nextStep(d);
    const wizardHelps = ns.stage >= 2 && ns.stage <= 4;
    const tones = {
        amber: 'bg-gradient-to-r from-amber-50 to-amber-100 border-amber-200',
        blue: 'bg-gradient-to-r from-sky-50 to-blue-100 border-blue-200',
        emerald: 'bg-gradient-to-r from-emerald-50 to-emerald-100 border-emerald-200',
        rose: 'bg-gradient-to-r from-rose-50 to-rose-100 border-rose-200',
        purple: 'bg-gradient-to-r from-purple-50 to-purple-100 border-purple-200'
    };
    const go = ns.action.view === 'wizard' ? 'window.startOnboarding()' : `window.router('${ns.action.view}')`;
    banner.innerHTML = `
        ${unseen ? `
        <div class="bg-teal-50 border border-teal-200 rounded-xl p-4 mb-4 flex items-start gap-3" role="status">
            <i data-lucide="message-square" class="w-5 h-5 text-teal-700 flex-shrink-0 mt-0.5"></i>
            <div class="min-w-0">
                <p class="text-sm font-bold text-slate-800">${a.signedOff ? 'Your supervisor has signed this project off or updated their comments' : 'Your supervisor has left comments or changed the sign-off'}</p>
                <button type="button" onclick="window.goToField('supervisor', 'slo11-signoff')" class="mt-1 text-sm text-teal-800 font-bold underline">Read them</button>
            </div>
        </div>` : ''}
        <div class="${tones[ns.tone] || tones.amber} border rounded-xl p-4 flex items-start gap-4">
            <div class="flex-shrink-0 w-10 h-10 rounded-full bg-white shadow-sm flex items-center justify-center">
                <i data-lucide="${ns.icon}" class="w-5 h-5 text-rcem-purple"></i>
            </div>
            <div class="flex-1 min-w-0">
                <div class="text-xs font-bold text-slate-500 uppercase mb-1">Your next step <span class="font-normal normal-case text-slate-400">· step ${ns.stage} of 16</span></div>
                <p class="text-sm font-bold text-slate-800">${escapeHtml(ns.title)}</p>
                <p class="text-sm text-slate-700 mt-0.5">${escapeHtml(ns.text)}</p>
                <button type="button" onclick="${go}" class="mt-2 text-xs bg-rcem-purple text-white px-3 py-1.5 rounded-lg font-medium hover:bg-indigo-800 inline-flex items-center gap-1">${escapeHtml(ns.action.label)} <i data-lucide="arrow-right" class="w-3 h-3"></i></button>
                ${wizardHelps ? '<button type="button" onclick="window.startOnboarding()" class="mt-2 ml-2 text-xs text-rcem-purple font-bold underline">Or carry on with the set-up wizard</button>' : ''}
            </div>
        </div>
        ${attention.length ? `
        <div class="bg-white border border-amber-300 rounded-xl p-4 mt-4">
            <p class="text-sm font-bold text-slate-800 flex items-center gap-2"><i data-lucide="bell" class="w-4 h-4 text-amber-600"></i> Needs attention</p>
            <ul class="mt-1 space-y-1 text-sm text-slate-700">${attention.map(x => `<li>${escapeHtml(x.text)} <button type="button" onclick="window.router('${x.view}')" class="text-rcem-purple font-bold underline">${x.label}</button></li>`).join('')}</ul>
        </div>` : ''}
        ${noSupervisor ? `
        <p class="text-sm text-slate-600 mt-2 px-1"><i data-lucide="user-plus" class="w-4 h-4 inline text-teal-700"></i> No supervisor added yet. <button type="button" onclick="window.goToField('supervisor', 'slo11-supervisor-email')" class="text-teal-800 font-bold underline">Add your supervisor</button> so they can comment and sign off.</p>` : ''}
    `;
}

function renderMiniChart() {
    const container = document.getElementById('dash-mini-chart');
    if (!container) return;
    
    const d = state.projectData;
    // Readable points only: a blank or text value from an older project or an
    // import would make the whole drawing fail (C10).
    const data = (d.chartData || []).filter(p => p && p.date && p.value !== '' && p.value !== null && p.value !== undefined && !isNaN(Number(p.value)));
    
    if (data.length === 0) {
        container.innerHTML = '<div class="text-center text-slate-400 py-12 text-sm">No data yet. Add data points in the Data view.</div>';
        return;
    }
    
    const sorted = [...data].sort((a, b) => new Date(a.date) - new Date(b.date));
    const values = sorted.map(x => Number(x.value));
    const max = Math.max(...values);
    const min = Math.min(...values);
    const range = max - min || 1;
    
    // Chart dimensions with margins for axis labels
    const W = 320, H = 200, MT = 10, MB = 40, ML = 50, MR = 16;
    const chartW = W - ML - MR;
    const chartH = H - MT - MB;
    
    // Same baseline median as the run chart (project-metrics.js chooseBaseline).
    const median = baselineMedian(sorted, d.pdsa) ?? 0;
    const medianY = MT + chartH - ((median - min) / range) * chartH;
    
    const points = values.map((v, i) => {
        const x = ML + (i / (values.length - 1 || 1)) * chartW;
        const y = MT + chartH - ((v - min) / range) * chartH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    
    // Y-axis ticks: round numbers inside the data range
    const rawStep = range / 3;
    const mag = Math.pow(10, Math.floor(Math.log10(rawStep || 1)));
    const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(v => v >= rawStep) || rawStep;
    const yTicks = [];
    for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) yTicks.push(v);
    const yTickSvg = yTicks.map(v => {
        const y = (MT + chartH - ((v - min) / range) * chartH).toFixed(1);
        return `<line x1="${ML - 4}" y1="${y}" x2="${ML}" y2="${y}" stroke="#cbd5e1" stroke-width="1"/>
                <text x="${ML - 6}" y="${y}" dominant-baseline="middle" text-anchor="end" font-size="10" fill="#64748b">${Number(v.toFixed(2))}</text>
                <line x1="${ML}" y1="${y}" x2="${W - MR}" y2="${y}" stroke="#f1f5f9" stroke-width="1"/>`;
    }).join('');
    
    // X-axis: show first, middle, last date labels
    const xLabels = [];
    if (sorted.length >= 1) xLabels.push({ i: 0, label: formatUkDate(sorted[0].date, true), anchor: sorted.length === 1 ? 'middle' : 'start' });
    if (sorted.length >= 3) xLabels.push({ i: Math.floor((sorted.length - 1) / 2), label: formatUkDate(sorted[Math.floor((sorted.length - 1) / 2)].date, true), anchor: 'middle' });
    if (sorted.length >= 2) xLabels.push({ i: sorted.length - 1, label: formatUkDate(sorted[sorted.length - 1].date, true), anchor: 'end' });
    
    const xLabelSvg = xLabels.map(({ i, label, anchor }) => {
        const x = (ML + (i / (values.length - 1 || 1)) * chartW).toFixed(1);
        return `<text x="${x}" y="${H - MB + 14}" text-anchor="${anchor}" font-size="10" fill="#64748b">${escapeHtml(label)}</text>`;
    }).join('');
    
    const settings = d.chartSettings || {};
    const yLabel = settings.yAxisLabel || 'Measure';
    
    container.innerHTML = `
        <div class="flex items-center justify-between mb-2">
            <span class="text-xs text-slate-500 font-medium">${sorted.length} data point${sorted.length !== 1 ? 's' : ''}</span>
            <span class="text-xs text-slate-400">Baseline median: <strong class="text-slate-600">${Number(median.toFixed(2))}</strong></span>
        </div>
        <svg width="100%" viewBox="0 0 ${W} ${H}" class="overflow-visible" role="img" aria-label="${escapeHtml(`Quick chart: ${sorted.length} points, latest ${sorted[sorted.length - 1].value} on ${formatUkDate(sorted[sorted.length - 1].date)}`)}">
            <!-- Y-axis -->
            <line x1="${ML}" y1="${MT}" x2="${ML}" y2="${MT + chartH}" stroke="#cbd5e1" stroke-width="1"/>
            <!-- X-axis -->
            <line x1="${ML}" y1="${MT + chartH}" x2="${W - MR}" y2="${MT + chartH}" stroke="#cbd5e1" stroke-width="1"/>
            <!-- Y ticks & gridlines -->
            ${yTickSvg}
            <!-- Median line -->
            <line x1="${ML}" y1="${medianY.toFixed(1)}" x2="${W - MR}" y2="${medianY.toFixed(1)}" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="5,4" opacity="0.7"/>
            <!-- Data line -->
            <polyline fill="none" stroke="#2d2e83" stroke-width="2.5" points="${points}" stroke-linejoin="round"/>
            <!-- Data points -->
            ${values.map((v, i) => {
                const x = (ML + (i / (values.length - 1 || 1)) * chartW).toFixed(1);
                const y = (MT + chartH - ((v - min) / range) * chartH).toFixed(1);
                return `<circle cx="${x}" cy="${y}" r="4" fill="#2d2e83" stroke="white" stroke-width="1.5"/>`;
            }).join('')}
            <!-- X-axis date labels -->
            ${xLabelSvg}
            <!-- Y-axis label -->
            <text x="12" y="${MT + chartH / 2}" transform="rotate(-90, 12, ${MT + chartH / 2})" text-anchor="middle" font-size="10" fill="#64748b" font-weight="500">${escapeHtml(yLabel)}</text>
        </svg>
    `;
}

function renderRecentActivity() {
    const container = document.getElementById('dash-activity');
    if (!container) return;
    
    const d = state.projectData;
    const activities = [];
    
    (d.pdsa || []).forEach(p => {
        activities.push({
            type: 'pdsa',
            icon: 'refresh-cw',
            color: 'text-blue-500',
            text: `PDSA Cycle: ${p.title || 'Untitled'}`,
            date: p.startDate || p.start || ''
        });
    });
    
    const recentData = [...(d.chartData || [])].sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 3);
    recentData.forEach(dp => {
        activities.push({
            type: 'data',
            icon: 'plus-circle',
            color: 'text-emerald-500',
            text: `Data: ${dp.value} (${dp.grade || 'No phase'})`,
            date: dp.date
        });
    });
    
    // ISO dates sort as strings; undated items (e.g. a PDSA with no start date) go last.
    activities.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    
    if (activities.length === 0) {
        container.innerHTML = '<div class="text-center text-slate-400 py-4 text-sm">No recent activity</div>';
        return;
    }
    
    container.innerHTML = activities.slice(0, 5).map(a => `
        <div class="flex items-center gap-3 py-2 border-b border-slate-100 last:border-0">
            <i data-lucide="${a.icon}" class="w-4 h-4 ${a.color}"></i>
            <div class="flex-1 text-sm text-slate-700 truncate">${escapeHtml(a.text)}</div>
            <div class="text-xs text-slate-400">${escapeHtml(formatUkDate(a.date) || a.date)}</div>
        </div>
    `).join('');
}

// ==========================================
// 3. CHECKLIST (DEFINE & MEASURE) VIEW
// ==========================================

// Cross-checks the narrative Outcome/Process/Balancing measure text fields
// on this checklist against the actual tracked data series in d.measures[]
// (each optionally tagged with a role via Add/Rename Measure on the Data
// page). Flags any narrative definition that has no linked tracked data
// yet, since writing a lovely balancing-measure description without ever
// tracking data against it is a common first-timer QIP pitfall.
// Operational definition, measure kind and the data collection plan, shown
// with the family of measures so the "what counts" questions are answered
// before the first data point. Also used on the Data & SPC page.
export function baselineProgressHtml(d) {
    const n = window.baselinePointCount ? window.baselinePointCount() : 0;
    const pdsaStarted = Array.isArray(d.pdsa) && d.pdsa.length > 0;
    const pct = Math.min(100, Math.round((n / QI.BASELINE_TARGET) * 100));
    const msg = pdsaStarted ? `${n} baseline point${n === 1 ? '' : 's'} before the first PDSA cycle.`
        : n >= QI.BASELINE_TARGET ? `${n} baseline points: enough to set your target and plan the first PDSA cycle.`
        : n >= QI.BASELINE_MIN ? `${n} of ${QI.BASELINE_TARGET} baseline points: the run chart rules now mean something. Finalise your aim and plan the first change.`
        : `${n} of ${QI.BASELINE_TARGET} baseline points collected. Keep going before testing a change.`;
    return `<div class="mt-2">
        <div class="flex items-center justify-between text-xs mb-1"><span class="font-semibold text-slate-600">Baseline progress</span><span class="text-slate-500">${n} / ${QI.BASELINE_TARGET}</span></div>
        <div class="w-full bg-slate-200 rounded-full h-1.5"><div class="h-1.5 rounded-full ${n >= QI.BASELINE_MIN ? 'bg-emerald-500' : 'bg-amber-400'}" style="width:${pct}%"></div></div>
        <p class="text-xs text-slate-500 mt-1">${msg}</p>
    </div>`;
}

function renderMeasureDefinitionBlock(d, c) {
    const plan = d.dataPlan || {};
    const kind = c.outcomeKind || '';
    const kinds = [['percentage', 'Percentage'], ['time', 'Time (minutes/hours)'], ['count', 'Count or rate']];
    const planField = (key, label, ph, type = 'text') => `<div><label class="block text-[11px] font-bold text-slate-500 mb-1">${label}</label><input type="${type}" aria-label="${escapeHtml(label)}" value="${escapeHtml(plan[key] || '')}" onchange="window.saveDataPlanField('${key}', this.value)" class="w-full p-2 border border-slate-300 rounded text-sm" placeholder="${escapeHtml(ph)}"></div>`;
    return `
        <div class="mt-4 border-t border-slate-100 pt-4 space-y-4">
            <div>
                <div class="flex flex-wrap items-center gap-3 mb-1">
                    <label class="block text-sm font-medium text-slate-700">Operational definition <span class="text-xs text-slate-400 font-normal">what exactly counts, so anyone would collect it the same way</span></label>
                    <span class="text-xs text-slate-500 ml-auto">Outcome measure is a:</span>
                    <select aria-label="Kind of outcome measure" onchange="window.setOutcomeKind(this.value)" class="text-xs p-1.5 border border-slate-300 rounded bg-white">
                        <option value="" ${kind ? '' : 'selected'}>Choose…</option>
                        ${kinds.map(([v, l]) => `<option value="${v}" ${kind === v ? 'selected' : ''}>${l}</option>`).join('')}
                    </select>
                </div>
                <textarea id="check-opdef" aria-label="Operational definition" onchange="window.saveChecklistField('operational_definition', this.value)"
                    class="w-full p-3 border border-slate-300 rounded-lg text-sm min-h-[80px]"
                    placeholder="Choose the kind of number above to get a template with the gaps to fill.">${escapeHtml(c.operational_definition || '')}</textarea>
            </div>
            <div class="bg-slate-50 border border-slate-200 rounded-lg p-3">
                <p class="text-xs font-bold text-slate-600 uppercase mb-2 flex items-center gap-2"><i data-lucide="clipboard-list" class="w-3.5 h-3.5 text-indigo-500"></i> Data collection plan</p>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                    ${planField('source', 'Where the data comes from', 'e.g. EPR sepsis flag and drug chart')}
                    ${planField('collector', 'Who collects it', 'e.g. me, with the audit department\'s weekly extract')}
                    <div><label class="block text-[11px] font-bold text-slate-500 mb-1">How often</label>
                        <select aria-label="How often you will collect data" onchange="window.saveDataPlanField('cadence', this.value)" class="w-full p-2 border border-slate-300 rounded text-sm bg-white">
                            ${['', 'daily', 'weekly', 'fortnightly', 'monthly'].map(v => `<option value="${v}" ${(plan.cadence || '') === v ? 'selected' : ''}>${v ? v[0].toUpperCase() + v.slice(1) : 'Choose…'}</option>`).join('')}
                        </select></div>
                    ${planField('sample', 'Sample per point', 'e.g. first ' + QI.SAMPLE_PER_POINT + ' eligible patients each week')}
                    ${planField('start', 'Baseline starts', '', 'date')}
                </div>
                ${baselineProgressHtml(d)}
            </div>
        </div>`;
}

function renderMeasureRoleCoverage(d, c) {
    const coverage = window.getMeasureRoleCoverage ? window.getMeasureRoleCoverage() : null;
    if (!coverage) return '';

    const roleMeta = {
        outcome: { label: 'Outcome', field: c.outcome_measure, dot: 'bg-emerald-400' },
        process: { label: 'Process', field: c.process_measure, dot: 'bg-blue-400' },
        balance: { label: 'Balancing', field: c.balance_measure, dot: 'bg-amber-400' }
    };

    const rows = Object.keys(roleMeta).map(role => {
        const meta = roleMeta[role];
        const cov = coverage[role];
        if (!meta.field || !meta.field.trim()) return '';
        let status, statusClass;
        if (cov.linkedCount === 0) {
            status = 'No tracked measure linked yet';
            statusClass = 'text-amber-700 bg-amber-50 border-amber-200';
        } else if (!cov.hasData) {
            status = 'Linked to "' + escapeHtml(cov.names.join(', ')) + '" but no data points yet';
            statusClass = 'text-amber-700 bg-amber-50 border-amber-200';
        } else {
            status = 'Tracked via "' + escapeHtml(cov.names.join(', ')) + '"';
            statusClass = 'text-emerald-700 bg-emerald-50 border-emerald-200';
        }
        return '<div class="flex items-center gap-2 text-xs px-3 py-2 rounded-lg border ' + statusClass + '">' +
            '<span class="w-2 h-2 rounded-full ' + meta.dot + ' flex-shrink-0"></span>' +
            '<span class="font-semibold">' + meta.label + ':</span> <span>' + status + '</span>' +
            '</div>';
    }).filter(Boolean).join('');

    if (!rows) return '';

    return '<div class="mt-4 pt-4 border-t border-slate-100">' +
        '<p class="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Data check: is each measure actually tracked?</p>' +
        '<div class="space-y-1.5">' + rows + '</div>' +
        '<p class="text-[11px] text-slate-400 mt-2">Tag a measure\'s role on the Data &amp; SPC page (Add Measure or the pencil icon on a measure tab) to link it here.</p>' +
        '</div>';
}

export function renderChecklist() {
    const d = state.projectData;
    if (!d) return;
    
    const container = document.getElementById('checklist-container');
    if (!container) return;
    
    const c = d.checklist || {};
    const swot = c.swot || {};
    const pest = c.pest || {};
    const swotMode = c.swotMode || 'swot';
    const swotOpen = !!c.swotOpen;
    const fmea = d.fmea || [];
    const spreadPlan = c.spreadPlan || {};
    
    // Completion dot helper
    const csDot = (ok) => ok
        ? '<span class="w-5 h-5 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center text-xs font-bold flex-shrink-0" title="Complete">✓</span>'
        : '<span class="w-5 h-5 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center text-xs flex-shrink-0" title="Not yet complete">○</span>';
    
    container.innerHTML = `
        <header class="mb-8">
            <h1 class="text-3xl font-bold text-slate-900 flex items-center gap-3">
                <i data-lucide="clipboard-check" class="text-rcem-purple"></i>
                Define & Measure
            </h1>
            <p class="text-slate-600 mt-2">Start with sections 1 to 4. The later ones stay folded until you reach them. <span class="whitespace-nowrap">* needed for the EM QIAT</span></p>
        </header>

        <!-- Section jump bar: this page is long on a phone, so each section is one tap away -->
        <nav aria-label="Jump to section" class="checklist-jump flex gap-1.5 overflow-x-auto scrollbar-thin -mx-1 px-1 pb-2 mb-4 sticky top-0 z-10 bg-slate-50/95 backdrop-blur">
            ${[[1,'Problem',!!c.problem_desc],[2,'Aim',!!c.aim],[3,'Measures',!!(c.outcome_measure && c.process_measure && c.balance_measure)],[4,'Ethics',!!(c.ethics || Object.values(c.hraChecklist||{}).some(v=>v))],[5,'Literature',!!(c.lit_review || (d.referencesList && d.referencesList.length > 0))],[6,'Results',!!c.results_analysis],[7,'Learning',!!(c.learning_points && c.sustainability)],[8,'FMEA',fmea.length > 0]].map(([n,label,done]) => `
                <button type="button" onclick="window.jumpToChecklistSection(${n})" class="flex-shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-semibold border ${done ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-white border-slate-200 text-slate-600'} hover:border-rcem-purple">
                    <span class="w-4 h-4 rounded-full ${done ? 'bg-emerald-500 text-white' : 'bg-slate-200 text-slate-600'} text-[10px] flex items-center justify-center">${done ? '✓' : n}</span>${label}
                </button>`).join('')}
        </nav>
        
        <section class="bg-white rounded-xl shadow-sm border border-slate-200 p-6 mb-6">
            <h2 id="cs-header-1" onclick="window.toggleChecklistSection(1)" class="text-lg font-bold text-slate-800 flex items-center gap-2 mb-4 cursor-pointer select-none"><button type="button" class="fold-btn" aria-expanded="true">
                <span class="w-8 h-8 rounded-full bg-red-100 text-red-600 flex items-center justify-center text-sm font-bold">1</span>
                Problem Definition
                ${csDot(!!c.problem_desc)}</button>
                <button onclick="window.showExample('problem');event.stopPropagation();" class="ml-auto text-xs text-indigo-600 border border-indigo-200 bg-indigo-50 px-2 py-1 rounded hover:bg-indigo-100 flex items-center gap-1">
                    <i data-lucide="eye" class="w-3 h-3"></i> See Example
                </button>
                <i data-lucide="chevron-down" id="cs-chevron-1" class="w-4 h-4 text-slate-400 flex-shrink-0"></i>
            </h2>
            <div class="space-y-4">
                <div>
                    <div class="flex justify-between items-center mb-1">
                        <label class="block text-sm font-medium text-slate-700">Problem Statement *</label>
                        <button onclick="window.openTopicBank()" class="text-xs text-rcem-purple hover:underline flex items-center gap-1"><i data-lucide="library" class="w-3 h-3"></i> Topic Ideas Bank</button>
                    </div>
                    <textarea id="check-problem" onchange="window.saveChecklistField('problem_desc', this.value)" oninput="window.updateFieldWC(this,'wc-problem')"
                        class="w-full p-3 border border-slate-300 rounded-lg text-sm min-h-[100px] focus:ring-2 focus:ring-rcem-purple focus:border-transparent"
                        placeholder="What is the current problem? Be specific about the gap between current and desired state.">${escapeHtml(c.problem_desc || '')}</textarea>
                    <div class="flex justify-end mt-1">
                        <span id="wc-problem" class="text-xs ${(() => { const w = wc(c.problem_desc||''); return w===0?'text-slate-300':w<20?'text-amber-500':w<250?'text-emerald-600 font-medium':'text-amber-600 font-medium'; })()}">${wc(c.problem_desc||'')}w</span>
                    </div>
                </div>
                <div>
                    <label class="block text-sm font-medium text-slate-700 mb-1">Department Context &amp; Setting</label>
                    <textarea id="check-context" onchange="window.saveChecklistField('problem_context', this.value)" 
                        class="w-full p-3 border border-slate-300 rounded-lg text-sm min-h-[80px] focus:ring-2 focus:ring-rcem-purple focus:border-transparent"
                        placeholder="Department setting, patient volume, governance framework (NatSSIPs/LOCSSIPs), and how patients and the public are involved (PPI).">${escapeHtml(c.problem_context || '')}</textarea>
                </div>
                <div>
                    <label class="block text-sm font-medium text-slate-700 mb-1">Baseline Evidence &amp; Data</label>
                    <textarea id="check-evidence" onchange="window.saveChecklistField('problem_evidence', this.value)" 
                        class="w-full p-3 border border-slate-300 rounded-lg text-sm min-h-[80px] focus:ring-2 focus:ring-rcem-purple focus:border-transparent"
                        placeholder="Baseline audit results, national standards gap, pilot data — what demonstrates the problem quantitatively?">${escapeHtml(c.problem_evidence || '')}</textarea>
                </div>

                <!-- SWOT / PEST collapsible panel -->
                <div class="border border-slate-200 rounded-lg overflow-hidden mt-2">
                    <button onclick="window.toggleSWOTPESTPanel()" class="w-full flex items-center justify-between text-left px-4 py-3 bg-slate-50 hover:bg-slate-100 text-sm font-semibold text-slate-700 transition-all">
                        <span class="flex items-center gap-2"><i data-lucide="layout-grid" class="w-4 h-4 text-indigo-500"></i> SWOT / PEST analysis (optional): strengths, weaknesses and outside pressures</span>
                        <i id="swot-chevron" data-lucide="chevron-down" class="w-4 h-4 text-slate-400 transition-transform" style="${swotOpen ? 'transform: rotate(180deg)' : ''}"></i>
                    </button>
                    <div id="swot-pest-body" class="${swotOpen ? '' : 'hidden'} p-4">
                        <!-- Mode toggle -->
                        <div class="flex gap-2 mb-4 items-center" data-hint="swot">
                            <button onclick="window.setSWOTMode('swot')" class="px-3 py-1 rounded text-xs font-bold border transition-all ${swotMode==='swot' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-300 hover:border-indigo-400'}">SWOT</button>
                            <button onclick="window.setSWOTMode('pest')" class="px-3 py-1 rounded text-xs font-bold border transition-all ${swotMode==='pest' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-300 hover:border-indigo-400'}">PEST</button>
                        </div>
                        <!-- SWOT grid -->
                        <div id="swot-grid" class="${swotMode==='swot' ? '' : 'hidden'} grid grid-cols-2 gap-3">
                            ${[['strengths','Strengths','bg-emerald-50 border-emerald-200','text-emerald-700'],['weaknesses','Weaknesses','bg-red-50 border-red-200','text-red-700'],['opportunities','Opportunities','bg-blue-50 border-blue-200','text-blue-700'],['threats','Threats','bg-amber-50 border-amber-200','text-amber-700']].map(([k,label,bg,txt]) => `
                            <div class="${bg} border rounded-lg p-3">
                                <label class="block text-xs font-bold ${txt} mb-1">${label}</label>
                                <textarea onchange="window.saveSWOTField('${k}',this.value)" class="w-full text-sm p-2 rounded border border-slate-200 min-h-[80px] resize-none" placeholder="${label}...">${escapeHtml(swot[k]||'')}</textarea>
                            </div>`).join('')}
                        </div>
                        <!-- PEST grid -->
                        <div id="pest-grid" class="${swotMode==='pest' ? '' : 'hidden'} grid grid-cols-2 gap-3">
                            ${[['political','Political','bg-purple-50 border-purple-200','text-purple-700'],['economic','Economic','bg-teal-50 border-teal-200','text-teal-700'],['social','Social','bg-pink-50 border-pink-200','text-pink-700'],['technological','Technological','bg-cyan-50 border-cyan-200','text-cyan-700']].map(([k,label,bg,txt]) => `
                            <div class="${bg} border rounded-lg p-3">
                                <label class="block text-xs font-bold ${txt} mb-1">${label}</label>
                                <textarea onchange="window.savePESTField('${k}',this.value)" class="w-full text-sm p-2 rounded border border-slate-200 min-h-[80px] resize-none" placeholder="${label}...">${escapeHtml(pest[k]||'')}</textarea>
                            </div>`).join('')}
                        </div>
                    </div>
                </div>
            </div>
        </section>
        
        <section class="bg-white rounded-xl shadow-sm border border-slate-200 p-6 mb-6">
            <h2 id="cs-header-2" onclick="window.toggleChecklistSection(2)" class="text-lg font-bold text-slate-800 flex items-center gap-2 mb-4 cursor-pointer select-none"><button type="button" class="fold-btn" aria-expanded="true">
                <span class="w-8 h-8 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center text-sm font-bold">2</span>
                SMART Aim
                ${csDot(!!c.aim)}</button>
                <button onclick="window.showExample('aim');event.stopPropagation();" class="ml-auto text-xs text-indigo-600 border border-indigo-200 bg-indigo-50 px-2 py-1 rounded hover:bg-indigo-100 flex items-center gap-1">
                    <i data-lucide="eye" class="w-3 h-3"></i> See Example
                </button>
                <i data-lucide="chevron-down" id="cs-chevron-2" class="w-4 h-4 text-slate-400 flex-shrink-0"></i>
            </h2>
            <div class="space-y-4">
                <div>
                    <div class="flex items-center justify-between mb-1">
                        <label class="block text-sm font-medium text-slate-700">Aim Statement *</label>
                        <a href="https://www.ihi.org/library/model-for-improvement/setting-aims" target="_blank" rel="noopener" class="flex items-center gap-1 text-[11px] text-indigo-600 hover:text-indigo-700 hover:underline">
                            <i data-lucide="external-link" class="w-3 h-3"></i> SMART aims guide
                        </a>
                    </div>
                    <textarea id="check-aim" onchange="window.saveChecklistField('aim', this.value)" oninput="window.updateFieldWC(this,'wc-aim'); window.refreshAimCoach('check-aim','aim-coach-box')"
                        class="w-full p-3 border border-slate-300 rounded-lg text-sm min-h-[80px] focus:ring-2 focus:ring-rcem-purple focus:border-transparent"
                        placeholder="To [increase/decrease] [measure] from [baseline] to [target] by [date]">${escapeHtml(c.aim || '')}</textarea>
                    <div id="aim-coach-box">${coachHtml(coachAim(c.aim, { rotationEnd: d.meta?.rotationEnd, arcpDate: d.meta?.arcpDate, baselineCount: window.baselinePointCount() }), escapeHtml)}</div>
                    <div class="flex justify-end mt-1 mb-2">
                        <span id="wc-aim" class="text-xs ${(() => { const w = wc(c.aim||''); return w===0?'text-slate-300':w<10?'text-amber-500':w<80?'text-emerald-600 font-medium':'text-amber-600 font-medium'; })()}">${wc(c.aim||'')}w</span>
                    </div>
                    <div class="mt-1 flex gap-2">
                        <button onclick="window.openSmartAimBuilder()" class="text-xs bg-white border border-slate-300 text-slate-700 px-3 py-1.5 rounded-full flex items-center gap-1 hover:bg-slate-50 transition-all">
                            <i data-lucide="edit-3" class="w-3 h-3"></i> Interactive Builder
                        </button>
                        <button id="btn-ai-aim" onclick="window.aiRefineAim()" class="ai-optional text-xs bg-gradient-to-r from-purple-500 to-indigo-500 text-white px-3 py-1.5 rounded-full flex items-center gap-1 hover:shadow-md transition-all">
                            <i data-lucide="sparkles" class="w-3 h-3"></i> AI Critique & Refine
                        </button>
                    </div>
                </div>
                <div class="flex items-start gap-3 p-3 bg-indigo-50 border border-indigo-200 rounded-lg">
                    <i data-lucide="target" class="w-4 h-4 text-indigo-500 flex-shrink-0 mt-1"></i>
                    <div class="flex-1">
                        <label class="block text-xs font-semibold text-indigo-800 mb-1">Numeric Target — draws a dashed line on your run chart</label>
                        <div class="flex items-center gap-2">
                            <input type="number" id="check-aim-target" aria-label="Numeric target" step="any" min="0"
                                onchange="window.saveChecklistField('aim_target', this.value); if(window.renderChart) setTimeout(window.renderChart, 50);"
                                value="${escapeHtml(String(c.aim_target || ''))}"
                                class="w-28 p-1.5 border border-indigo-300 rounded text-sm bg-white focus:ring-2 focus:ring-indigo-400"
                                placeholder="e.g. 90">
                            <span class="text-xs text-indigo-700">Enter the target value (number only — e.g. 90 for 90%)</span>
                        </div>
                    </div>
                </div>
                <div>
                    <label class="block text-sm font-medium text-slate-700 mb-1">Secondary SMART Aim <span class="text-xs text-slate-400 font-normal">(optional — for dual-aim projects)</span></label>
                    <textarea id="check-aim2" onchange="window.saveChecklistField('aim2', this.value)" 
                        class="w-full p-3 border border-slate-300 rounded-lg text-sm min-h-[60px] focus:ring-2 focus:ring-rcem-purple focus:border-transparent"
                        placeholder="Optional secondary aim — e.g. a patient experience or staff wellbeing outcome measure">${escapeHtml(c.aim2 || '')}</textarea>
                </div>
            </div>
        </section>
        
        <section class="bg-white rounded-xl shadow-sm border border-slate-200 p-6 mb-6">
            <h2 id="cs-header-3" onclick="window.toggleChecklistSection(3)" class="text-lg font-bold text-slate-800 flex items-center gap-2 mb-4 cursor-pointer select-none"><button type="button" class="fold-btn" aria-expanded="true">
                <span class="w-8 h-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-sm font-bold">3</span>
                Family of Measures
                ${csDot(!!(c.outcome_measure && c.process_measure && c.balance_measure))}</button>
                <a onclick="event.stopPropagation();" href="https://www.ihi.org/library/model-for-improvement/establishing-measures" target="_blank" rel="noopener" class="ml-auto text-xs text-slate-500 border border-slate-200 bg-slate-50 px-2 py-1 rounded hover:bg-slate-100 flex items-center gap-1">
                    <i data-lucide="external-link" class="w-3 h-3"></i> Measures guide
                </a>
                <button onclick="window.showExample('measures');event.stopPropagation();" class="text-xs text-indigo-600 border border-indigo-200 bg-indigo-50 px-2 py-1 rounded hover:bg-indigo-100 flex items-center gap-1">
                    <i data-lucide="eye" class="w-3 h-3"></i> See Example
                </button>
                <i data-lucide="chevron-down" id="cs-chevron-3" class="w-4 h-4 text-slate-400 flex-shrink-0"></i>
            </h2>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                    <label class="block text-sm font-medium text-slate-700 mb-1">
                        <span class="text-emerald-600">●</span> Outcome (primary) measure *
                    </label>
                    <textarea id="check-outcome" onchange="window.saveChecklistField('outcome_measure', this.value)"
                        class="w-full p-3 border border-slate-300 rounded-lg text-sm min-h-[80px]"
                        placeholder="Usually the measure in your aim, e.g. % of red-flag sepsis patients given IV antibiotics within 60 minutes">${escapeHtml(c.outcome_measure || '')}</textarea>
                </div>
                <div>
                    <label class="block text-sm font-medium text-slate-700 mb-1">
                        <span class="text-blue-600">●</span> Process Measure *
                    </label>
                    <textarea id="check-process" onchange="window.saveChecklistField('process_measure', this.value)"
                        class="w-full p-3 border border-slate-300 rounded-lg text-sm min-h-[80px]"
                        placeholder="Are the steps being followed correctly?">${escapeHtml(c.process_measure || '')}</textarea>
                </div>
                <div>
                    <label class="block text-sm font-medium text-slate-700 mb-1">
                        <span class="text-amber-600">●</span> Balancing Measure *
                    </label>
                    <textarea id="check-balance" onchange="window.saveChecklistField('balance_measure', this.value)"
                        class="w-full p-3 border border-slate-300 rounded-lg text-sm min-h-[80px]"
                        placeholder="Are we causing problems elsewhere?">${escapeHtml(c.balance_measure || '')}</textarea>
                </div>
            </div>
            ${renderMeasureRoleCoverage(d, c)}
            ${renderMeasureDefinitionBlock(d, c)}
        </section>
        
        <section class="bg-white rounded-xl shadow-sm border border-slate-200 p-6 mb-6">
            <h2 id="cs-header-4" onclick="window.toggleChecklistSection(4)" class="text-lg font-bold text-slate-800 flex items-center gap-2 mb-4 cursor-pointer select-none"><button type="button" class="fold-btn" aria-expanded="true">
                <span class="w-8 h-8 rounded-full bg-purple-100 text-purple-600 flex items-center justify-center text-sm font-bold">4</span>
                Ethics & Governance
                ${csDot(!!(c.ethics || Object.values(c.hraChecklist||{}).some(v=>v)))}</button>
                <button onclick="window.open('https://www.hra-decisiontools.org.uk/research/',\'_blank\',\'noopener,noreferrer\');event.stopPropagation();" class="ml-auto text-xs text-indigo-600 border border-indigo-200 bg-indigo-50 px-2 py-1 rounded hover:bg-indigo-100 flex items-center gap-1">
                    <i data-lucide="external-link" class="w-3 h-3"></i> HRA Decision Tool
                </button>
                <i data-lucide="chevron-down" id="cs-chevron-4" class="w-4 h-4 text-slate-400 flex-shrink-0"></i>
            </h2>
            <div class="space-y-3 mb-4">
                <p class="text-xs text-slate-500 bg-slate-50 p-3 rounded-lg border border-slate-200">Complete the HRA Decision Tool online, then answer these questions. They give a rough guide to whether this is service evaluation or QI (no research ethics needed) or research (ethics needed). The HRA tool's answer is the one to record.</p>
                ${[{
                    key: 'q1', label: 'Is the main purpose to produce new knowledge that applies beyond your own service (research)?',
                    hint: 'Most QI projects answer No: they improve or evaluate care in your own department.'
                }, {
                    key: 'q2', label: 'Are patients randomised, or given a treatment or test outside normal care?',
                    hint: 'Most QI projects answer No. Yes makes it more likely to need ethics approval.'
                }, {
                    key: 'q3', label: 'Is this registered with your Trust\'s Audit/QI department or Clinical Governance?',
                    hint: 'All QI projects should be registered locally regardless of HRA outcome'
                }, {
                    key: 'q4', label: 'Have you asked your Trust information governance lead or Caldicott Guardian about the data you will collect?',
                    hint: 'Ask before you extract identifiable data, and always if data will leave the care team (HQIP, 2021).'
                }].map(q => {
                    const val = (c.hraChecklist || {})[q.key] || '';
                    return `<div class="border border-slate-200 rounded-lg p-3">
                        <p class="text-sm font-medium text-slate-700 mb-2">${q.label}</p>
                        <p class="text-xs text-slate-400 italic mb-2">${q.hint}</p>
                        <div class="flex gap-4">
                            <label class="flex items-center gap-2 cursor-pointer">
                                <input type="radio" name="hra-${q.key}" value="yes" ${val === 'yes' ? 'checked' : ''} onchange="window.saveHRAField('${q.key}', 'yes')">
                                <span class="text-sm text-slate-700 font-medium">Yes</span>
                            </label>
                            <label class="flex items-center gap-2 cursor-pointer">
                                <input type="radio" name="hra-${q.key}" value="no" ${val === 'no' ? 'checked' : ''} onchange="window.saveHRAField('${q.key}', 'no')">
                                <span class="text-sm text-slate-700 font-medium">No</span>
                            </label>
                            <label class="flex items-center gap-2 cursor-pointer">
                                <input type="radio" name="hra-${q.key}" value="pending" ${val === 'pending' ? 'checked' : ''} onchange="window.saveHRAField('${q.key}', 'pending')">
                                <span class="text-sm text-slate-700 font-medium">Not sure yet</span>
                            </label>
                        </div>
                    </div>`;
                }).join('')}
            </div>
            ${(() => {
                const hra = c.hraChecklist || {};
                const answered = [hra.q1, hra.q2, hra.q3, hra.q4].filter(v => v && v !== '');
                if (answered.length === 4) {
                    const needsEthics = hra.q1 === 'yes' || hra.q2 === 'yes';
                    return `<div class="mb-4 p-3 rounded-lg border ${needsEthics ? 'bg-red-50 border-red-200' : 'bg-emerald-50 border-emerald-200'}">
                        <p class="text-sm font-bold ${needsEthics ? 'text-red-800' : 'text-emerald-800'}">
                            ${needsEthics ? '⚠️ Likely requires formal ethics approval — consult your Trust R&D department.' : '✓ Likely qualifies as Service Evaluation / QI — no formal ethics approval required.'}
                        </p>
                    </div>`;
                }
                return '';
            })()}
            <div>
                <label class="block text-sm font-medium text-slate-700 mb-1">Notes / Registration Reference</label>
                <textarea id="check-ethics" onchange="window.saveChecklistField('ethics', this.value)"
                    class="w-full p-3 border border-slate-300 rounded-lg text-sm min-h-[80px]"
                    placeholder="e.g. Registered as Service Evaluation: Ref AUD-2024-0142. No consent required. Caldicott approval obtained.">${escapeHtml(c.ethics || '')}</textarea>
            </div>
        </section>
        
        <section class="bg-white rounded-xl shadow-sm border border-slate-200 p-6 mb-6">
            <h2 id="cs-header-5" onclick="window.toggleChecklistSection(5)" class="text-lg font-bold text-slate-800 flex items-center gap-2 mb-4 cursor-pointer select-none"><button type="button" class="fold-btn" aria-expanded="true">
                <span class="w-8 h-8 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center text-sm font-bold">5</span>
                Literature Review
                ${csDot(!!(c.lit_review || (d.referencesList && d.referencesList.length > 0)))}</button>
                <i data-lucide="chevron-down" id="cs-chevron-5" class="w-4 h-4 text-slate-400 flex-shrink-0 ml-auto"></i>
            </h2>
            <!-- Structured reference list -->
            <div class="mb-5">
                <div class="flex justify-between items-center mb-2">
                    <label class="text-sm font-medium text-slate-700">Reference List</label>
                    <button onclick="window.addReference()" class="text-xs bg-slate-800 text-white px-2.5 py-1 rounded flex items-center gap-1 hover:bg-slate-700">
                        <i data-lucide="plus" class="w-3 h-3"></i> Add Reference
                    </button>
                </div>
                <div id="reference-list" class="space-y-2">
                    ${(c.referencesList || []).length === 0
                        ? `<p class="text-xs text-slate-400 italic py-2">No references added yet. Click 'Add Reference' to build your bibliography.</p>`
                        : (c.referencesList || []).map((ref, ri) => `
                        <div class="border border-slate-200 rounded-lg p-3 bg-slate-50" id="ref-${ri}">
                            <div class="grid grid-cols-2 gap-2 mb-2">
                                <input type="text" value="${escapeHtml(ref.authors || '')}" placeholder="Authors" onchange="window.updateReference(${ri}, 'authors', this.value)" class="p-1.5 border border-slate-300 rounded text-xs">
                                <input type="text" value="${escapeHtml(ref.year || '')}" placeholder="Year" onchange="window.updateReference(${ri}, 'year', this.value)" class="p-1.5 border border-slate-300 rounded text-xs">
                            </div>
                            <input type="text" value="${escapeHtml(ref.title || '')}" placeholder="Title / Guideline name" onchange="window.updateReference(${ri}, 'title', this.value)" class="w-full p-1.5 border border-slate-300 rounded text-xs mb-2">
                            <div class="flex gap-2 items-start">
                                <textarea placeholder="Key finding / relevance to your project" onchange="window.updateReference(${ri}, 'keyFinding', this.value)" class="flex-1 p-1.5 border border-slate-300 rounded text-xs min-h-[40px]">${escapeHtml(ref.keyFinding || '')}</textarea>
                                <button onclick="window.deleteReference(${ri})" class="text-red-400 hover:text-red-600 p-1 flex-shrink-0" title="Remove reference">
                                    <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                                </button>
                            </div>
                        </div>`).join('')
                    }
                </div>
            </div>
            <div>
                <label class="block text-sm font-medium text-slate-700 mb-1">Additional Notes / Narrative</label>
                <textarea id="check-litreview" onchange="window.saveChecklistField('lit_review', this.value)"
                    class="w-full p-3 border border-slate-300 rounded-lg text-sm min-h-[100px]"
                    placeholder="Additional commentary on the evidence base, gaps in literature, or how evidence supports your project...">${escapeHtml(c.lit_review || '')}</textarea>
                <div class="mt-2">
                    <button onclick="window.aiSuggestEvidence()" class="text-xs bg-gradient-to-r from-purple-500 to-indigo-500 text-white px-3 py-1.5 rounded-full flex items-center gap-1 hover:shadow-md transition-all">
                        <i data-lucide="sparkles" class="w-3 h-3"></i> AI Suggest Evidence
                    </button>
                </div>
            </div>
        </section>
        
        <section class="bg-white rounded-xl shadow-sm border border-slate-200 p-6 mb-6">
            <h2 id="cs-header-6" onclick="window.toggleChecklistSection(6)" class="text-lg font-bold text-slate-800 flex items-center gap-2 mb-4 cursor-pointer select-none"><button type="button" class="fold-btn" aria-expanded="true">
                <span class="w-8 h-8 rounded-full bg-sky-100 text-sky-600 flex items-center justify-center text-sm font-bold">6</span>
                Results & Analysis
                ${csDot(!!c.results_analysis)}</button>
                <i data-lucide="chevron-down" id="cs-chevron-6" class="w-4 h-4 text-slate-400 flex-shrink-0 ml-auto"></i>
            </h2>
            <div>
                <label class="block text-sm font-medium text-slate-700 mb-1">Analysis of Results</label>
                <textarea id="check-results" onchange="window.saveChecklistField('results_analysis', this.value)"
                    class="w-full p-3 border border-slate-300 rounded-lg text-sm min-h-[120px]"
                    placeholder="What do your charts show? Any special cause variation? What patterns emerged?">${escapeHtml(c.results_analysis || '')}</textarea>
            </div>
        </section>
        
        <section class="bg-white rounded-xl shadow-sm border border-slate-200 p-6 mb-6">
            <h2 id="cs-header-7" onclick="window.toggleChecklistSection(7)" class="text-lg font-bold text-slate-800 flex items-center gap-2 mb-4 cursor-pointer select-none"><button type="button" class="fold-btn" aria-expanded="true">
                <span class="w-8 h-8 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center text-sm font-bold">7</span>
                Learning & Sustainability
                ${csDot(!!(c.learning_points && c.sustainability))}</button>
                <button onclick="window.openHandoverNote();event.stopPropagation();" class="ml-auto text-xs text-teal-700 border border-teal-200 bg-teal-50 px-2 py-1 rounded hover:bg-teal-100 flex items-center gap-1" title="A one-page note for your successor and sponsor: aim, measures, data plan, what was tested, who owns what next">
                    <i data-lucide="file-output" class="w-3 h-3"></i> Handover note
                </button>
                <i data-lucide="chevron-down" id="cs-chevron-7" class="w-4 h-4 text-slate-400 flex-shrink-0"></i>
            </h2>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-slate-700 mb-1">Key Learning Points</label>
                    <textarea id="check-learning" onchange="window.saveChecklistField('learning_points', this.value)"
                        class="w-full p-3 border border-slate-300 rounded-lg text-sm min-h-[100px]"
                        placeholder="What worked? What didn't? What would you do differently?">${escapeHtml(c.learning_points || '')}</textarea>
                </div>
                <div>
                    <label class="block text-sm font-medium text-slate-700 mb-1">Sustainability Summary</label>
                    <textarea id="check-sustainability" onchange="window.saveChecklistField('sustainability', this.value)"
                        class="w-full p-3 border border-slate-300 rounded-lg text-sm min-h-[100px]"
                        placeholder="Who owns each change after you leave, how the measure keeps being collected, and who will see the run chart.">${escapeHtml(c.sustainability || '')}</textarea>
                </div>
            </div>
            <!-- Sustainability & Spread Planner -->
            <div class="mt-4 border border-teal-200 rounded-lg overflow-hidden">
                <div class="bg-teal-50 px-4 py-3 flex items-center gap-2">
                    <i data-lucide="rocket" class="w-4 h-4 text-teal-600"></i>
                    <span class="text-sm font-bold text-teal-800" data-hint="sustainability summary">Sustainability &amp; Spread Planner</span>
                </div>
                <div class="p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                        <label class="block text-xs font-bold text-slate-600 mb-1">Who Will Adopt This? (Target adopters)</label>
                        <textarea onchange="window.saveSpreadField('whoAdopts',this.value)" class="w-full p-2 border border-slate-300 rounded text-sm min-h-[70px]" placeholder="Other EDs, ward teams, national rollout...">${escapeHtml(spreadPlan.whoAdopts||'')}</textarea>
                    </div>
                    <div>
                        <label class="block text-xs font-bold text-slate-600 mb-1">Infrastructure Required</label>
                        <textarea onchange="window.saveSpreadField('infrastructure',this.value)" class="w-full p-2 border border-slate-300 rounded text-sm min-h-[70px]" placeholder="IT systems, training, resources needed...">${escapeHtml(spreadPlan.infrastructure||'')}</textarea>
                    </div>
                    <div>
                        <label class="block text-xs font-bold text-slate-600 mb-1">Maintenance Plan (Who owns it?)</label>
                        <textarea onchange="window.saveSpreadField('maintenancePlan',this.value)" class="w-full p-2 border border-slate-300 rounded text-sm min-h-[70px]" placeholder="Named owner, governance, audit cycle...">${escapeHtml(spreadPlan.maintenancePlan||'')}</textarea>
                    </div>
                    <div>
                        <label class="block text-xs font-bold text-slate-600 mb-1">Spread Timeline</label>
                        <textarea onchange="window.saveSpreadField('spreadTimeline',this.value)" class="w-full p-2 border border-slate-300 rounded text-sm min-h-[70px]" placeholder="Phase 1: 3 months — local; Phase 2: 6 months — regional...">${escapeHtml(spreadPlan.spreadTimeline||'')}</textarea>
                    </div>
                    <div class="md:col-span-2">
                        <label class="block text-xs font-bold text-slate-600 mb-1">Embedding Strategy (how will change become routine?)</label>
                        <textarea onchange="window.saveSpreadField('embeddingStrategy',this.value)" class="w-full p-2 border border-slate-300 rounded text-sm min-h-[70px]" placeholder="SOP update, induction inclusion, mandatory training, guideline integration...">${escapeHtml(spreadPlan.embeddingStrategy||'')}</textarea>
                    </div>
                </div>
            </div>
            <div class="mt-4">
                <label class="block text-sm font-medium text-slate-700 mb-1">Next Year's PDP</label>
                <textarea id="check-next-pdp" onchange="window.saveChecklistField('next_pdp', this.value)"
                    class="w-full p-3 border border-slate-300 rounded-lg text-sm min-h-[80px]"
                    placeholder="What specific QI skills do you want to develop next year?">${escapeHtml(c.next_pdp || '')}</textarea>
            </div>
        </section>

        <!-- Section 8: FMEA Risk Table -->
        <section class="bg-white rounded-xl shadow-sm border border-slate-200 p-6 mb-6">
            <h2 id="fmea-section" onclick="const shut = this.nextElementSibling.classList.toggle('hidden'); this.querySelector('.fold-btn').setAttribute('aria-expanded', String(!shut));" class="text-lg font-bold text-slate-800 flex items-center gap-2 mb-1 cursor-pointer select-none"><button type="button" class="fold-btn" aria-expanded="${fmea.length > 0}">
                <span class="w-8 h-8 rounded-full bg-orange-100 text-orange-600 flex items-center justify-center text-sm font-bold">8</span>
                What could go wrong: failure mode and effect analysis (FMEA, optional)
                ${csDot(fmea.length > 0)}</button>
                <i data-lucide="chevron-down" class="w-4 h-4 text-slate-400 flex-shrink-0 ml-auto"></i>
            </h2>
            <div class="${fmea.length ? '' : 'hidden'}">
                <p class="text-xs text-slate-500 mb-3">Proactively identify where your QI process could fail, assess risk (Likelihood × Severity × Detectability = risk priority number, RPN), and plan mitigations. Scores run 1 to 5, so the maximum RPN is 125; in this app RPN ≥ 50 = High risk (red), ≥ 20 = Medium (amber), &lt; 20 = Low (green).</p>
                <div class="overflow-x-auto">
                    <table class="w-full text-xs border-collapse" id="fmea-table">
                        <thead>
                            <tr class="bg-slate-100">
                                <th class="border border-slate-200 px-2 py-2 text-left font-semibold text-slate-600">Process Step</th>
                                <th class="border border-slate-200 px-2 py-2 text-left font-semibold text-slate-600">Failure Mode</th>
                                <th class="border border-slate-200 px-2 py-2 text-left font-semibold text-slate-600">Effect on Patient/Process</th>
                                <th class="border border-slate-200 px-2 py-2 text-center font-semibold text-slate-600 w-10" title="Likelihood 1-5">L</th>
                                <th class="border border-slate-200 px-2 py-2 text-center font-semibold text-slate-600 w-10" title="Severity 1-5">S</th>
                                <th class="border border-slate-200 px-2 py-2 text-center font-semibold text-slate-600 w-10" title="Detectability 1-5">D</th>
                                <th class="border border-slate-200 px-2 py-2 text-center font-semibold text-slate-600 w-14">RPN</th>
                                <th class="border border-slate-200 px-2 py-2 text-left font-semibold text-slate-600">Mitigation</th>
                                <th class="border border-slate-200 px-2 py-2 w-8"><span class="sr-only">Remove</span></th>
                            </tr>
                        </thead>
                        <tbody id="fmea-body">
                            ${fmea.length === 0 ? '<tr><td colspan="9" class="border border-slate-200 px-3 py-4 text-center text-slate-400">No rows yet — click &quot;Add Row&quot; to begin</td></tr>' :
                            fmea.map((row, i) => {
                                // Scores are forced to whole numbers 1-5 here, because a stored project is not
                                // checked by the database and the values go into the page.
                                const sc = v => Math.min(5, Math.max(1, parseInt(v, 10) || 1));
                                const L = sc(row.likelihood), S = sc(row.severity), D = sc(row.detectability);
                                const rpn = L * S * D;
                                const rpnClass = rpn >= 50 ? 'bg-red-100 text-red-700 font-bold' : rpn >= 20 ? 'bg-amber-100 text-amber-700 font-bold' : 'bg-green-100 text-green-700 font-bold';
                                return `<tr>
                                    <td class="border border-slate-200 px-1 py-1"><input type="text" value="${escapeHtml(row.step||'')}" aria-label="Process step (row ${i + 1})" onchange="window.updateFMEARow(${i},'step',this.value)" class="w-full p-1 text-xs border-0 focus:ring-1 focus:ring-rcem-purple rounded" placeholder="Step..."/></td>
                                    <td class="border border-slate-200 px-1 py-1"><input type="text" value="${escapeHtml(row.failureMode||'')}" aria-label="Failure mode (row ${i + 1})" onchange="window.updateFMEARow(${i},'failureMode',this.value)" class="w-full p-1 text-xs border-0 focus:ring-1 focus:ring-rcem-purple rounded" placeholder="What could go wrong?"/></td>
                                    <td class="border border-slate-200 px-1 py-1"><input type="text" value="${escapeHtml(row.effect||'')}" aria-label="Effect (row ${i + 1})" onchange="window.updateFMEARow(${i},'effect',this.value)" class="w-full p-1 text-xs border-0 focus:ring-1 focus:ring-rcem-purple rounded" placeholder="Impact..."/></td>
                                    <td class="border border-slate-200 px-1 py-1 text-center"><input type="number" min="1" max="5" data-fmea="likelihood" aria-label="Likelihood, 1 to 5 (row ${i + 1})" value="${L}" onchange="window.updateFMEARow(${i},'likelihood',this.value)" class="w-10 p-1 text-xs text-center border border-slate-200 rounded"/></td>
                                    <td class="border border-slate-200 px-1 py-1 text-center"><input type="number" min="1" max="5" data-fmea="severity" aria-label="Severity, 1 to 5 (row ${i + 1})" value="${S}" onchange="window.updateFMEARow(${i},'severity',this.value)" class="w-10 p-1 text-xs text-center border border-slate-200 rounded"/></td>
                                    <td class="border border-slate-200 px-1 py-1 text-center"><input type="number" min="1" max="5" data-fmea="detectability" aria-label="Detectability, 1 to 5 (row ${i + 1})" value="${D}" onchange="window.updateFMEARow(${i},'detectability',this.value)" class="w-10 p-1 text-xs text-center border border-slate-200 rounded"/></td>
                                    <td class="border border-slate-200 px-1 py-1 text-center"><span class="rpn-badge px-2 py-1 rounded ${rpnClass}">${rpn}</span></td>
                                    <td class="border border-slate-200 px-1 py-1"><input type="text" value="${escapeHtml(row.mitigation||'')}" aria-label="Mitigation (row ${i + 1})" onchange="window.updateFMEARow(${i},'mitigation',this.value)" class="w-full p-1 text-xs border-0 focus:ring-1 focus:ring-rcem-purple rounded" placeholder="Action to reduce risk..."/></td>
                                    <td class="border border-slate-200 px-1 py-1 text-center"><button onclick="window.deleteFMEARow(${i})" class="text-red-400 hover:text-red-600 p-1" title="Delete row" aria-label="Delete row ${i + 1}"><i data-lucide="trash-2" class="w-3 h-3"></i></button></td>
                                </tr>`;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
                <button onclick="window.addFMEARow()" class="mt-3 flex items-center gap-2 px-3 py-2 bg-orange-50 border border-orange-200 text-orange-700 rounded-lg text-xs font-semibold hover:bg-orange-100 transition-all">
                    <i data-lucide="plus" class="w-3 h-3"></i> Add Row
                </button>
            </div>
        </section>
    `;
    
    if (typeof lucide !== 'undefined') lucide.createIcons();
    applyChecklistFolds(d, c);
}

export function saveSmartAim() {
    const aim = document.getElementById('check-aim')?.value || '';
    if (!state.projectData.checklist) state.projectData.checklist = {};
    state.projectData.checklist.aim = aim;
    if (window.saveData) window.saveData();
    showToast('Aim saved', 'success');
}

// ==========================================
// 4. DATA VIEW
// ==========================================

window.renderSignalPanel = renderSignalPanel;
function renderSignalPanel() {
    const panel = document.getElementById('signal-panel');
    if (!panel) return;

    const mode = state.projectData?.chartSettings?.mode || 'run';
    const sig = window.lastRunChartSignals;
    if (mode !== 'run' || !sig || !sig.data || sig.data.length < 2) { panel.innerHTML = ''; return; }

    const { rule1, rule2, rule3, data, median, baseline, unit } = sig;
    const medText = median === null || median === undefined ? '–' : withUnit(median, unit);
    const n = data.length;
    const fewBaseline = baseline && baseline.count < QI.BASELINE_MIN;
    const baselineNote = baseline ? `Median ${escapeHtml(medText)} from ${escapeHtml(baseline.text)}.` : '';
    const cautions = [];
    if (n < QI.BASELINE_MIN) cautions.push(`With ${n} points the run chart rules can't say much yet — keep collecting (${QI.BASELINE_MIN} to ${QI.BASELINE_TARGET} is the target).`);
    else if (fewBaseline) cautions.push(`Your baseline has fewer than ${QI.BASELINE_MIN} points, so treat the median (and any signals) with some caution.`);
    const cautionHtml = cautions.length ? `<p class="text-xs text-slate-500 mt-2">${cautions.join(' ')}</p>` : '';

    if (!rule1 && !rule2 && !rule3) {
        panel.innerHTML = `
            <div class="mt-3 p-3 bg-slate-50 border border-slate-200 rounded-lg text-sm">
                <div class="flex items-start gap-3">
                    <i data-lucide="activity" class="w-5 h-5 text-slate-400 flex-shrink-0 mt-0.5"></i>
                    <div>
                        <p class="text-slate-700"><strong>No run chart signals yet</strong> — no shift, trend or unusual point in ${n} points. Variation so far looks random around the median.</p>
                        <p class="text-xs text-slate-500 mt-1">${baselineNote}</p>
                        ${cautionHtml}
                    </div>
                </div>
            </div>`;
    } else {
        const item = (tag, colour, title, text) => `
            <div class="flex gap-3">
                <span class="w-6 h-6 rounded-full ${colour} flex items-center justify-center text-[10px] font-bold flex-shrink-0">${tag}</span>
                <div><p class="text-sm font-bold text-slate-800">${title}</p><p class="text-xs text-slate-600 mt-0.5">${text}</p></div>
            </div>`;
        const items = [];
        if (rule2) items.push(item('S', 'bg-amber-100 text-amber-700', 'Shift', '6 or more points in a row on one side of the median (amber points). This is the classic sign that the process has changed — check whether it lines up with one of your PDSA cycles.'));
        if (rule3) items.push(item('T', 'bg-orange-100 text-orange-700', 'Trend', '5 or more points in a row all rising or all falling (orange points). Suggests a gradual, sustained change.'));
        if (rule1) items.push(item('!', 'bg-red-100 text-red-700', 'Unusual point', 'A value much further from the rest than normal (red point). Check it was entered correctly, then look for a special cause on that date.'));
        panel.innerHTML = `
            <div class="mt-3 p-4 bg-amber-50 border border-amber-200 rounded-lg">
                <div class="flex items-center justify-between mb-3 gap-2">
                    <h4 class="text-sm font-bold text-amber-900 flex items-center gap-2">
                        <i data-lucide="sparkle" class="w-4 h-4"></i> Non-random variation detected
                    </h4>
                    ${window.hasAI && window.hasAI() && !state.isReadOnly ? `
                    <button onclick="window.aiAnalyseChart()" class="text-xs bg-gradient-to-r from-purple-500 to-indigo-500 text-white px-3 py-1 rounded-full flex items-center gap-1 hover:shadow-md transition-all">
                        <i data-lucide="sparkles" class="w-3 h-3"></i> AI Interpret
                    </button>` : ''}
                </div>
                <div class="space-y-3">${items.join('')}</div>
                <p class="text-xs text-amber-800 mt-3 pt-3 border-t border-amber-200">${baselineNote} A signal tells you something changed, not whether it's an improvement — say what you think caused it in Results Interpretation.</p>
                ${cautionHtml}
            </div>`;
    }
    if (typeof lucide !== 'undefined') lucide.createIcons({ nodes: [panel] });
}

// Renders the measure tab bar in the Data view, letting the user switch
// between, add, rename, or delete tracked measures (e.g. "Time to Kit"
// and "Knowledge Assessment Score" as separate datasets/charts).
export function renderMeasureTabs() {
    const d = state.projectData;
    const bar = document.getElementById('measure-tabs-bar');
    if (!bar || !d) return;

    const measures = Array.isArray(d.measures) ? d.measures : [];
    if (measures.length === 0) { bar.innerHTML = ''; return; }

    const activeId = d.activeMeasureId || measures[0].id;

    const readOnly = !!state.isReadOnly;
    const ROLE_DOT = { outcome: 'bg-emerald-400', process: 'bg-blue-400', balance: 'bg-amber-400' };
    const TYPE_ABBR = { proportion: '%', continuous: '⏱', count: '#', score: '★', categorical: '▤' };
    bar.innerHTML = measures.map(m => {
        const isActive = m.id === activeId;
        const count = Array.isArray(m.chartData) ? m.chartData.length : 0;
        const base = isActive
            ? 'bg-rcem-purple text-white shadow'
            : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50';
        const roleDot = ROLE_DOT[m.role] ? `<span class="w-1.5 h-1.5 rounded-full ${ROLE_DOT[m.role]}" title="${escapeHtml(m.role)} measure"></span>` : '';
        const typeAbbr = TYPE_ABBR[m.measureType] ? `<span class="opacity-60" title="${escapeHtml(m.measureType)}">${TYPE_ABBR[m.measureType]}</span>` : '';
        const editControls = readOnly ? '' : `
                <span class="measure-edit ${isActive ? 'inline-flex' : 'hidden group-hover:inline-flex'} items-center gap-0.5 ml-1">
                    <button aria-label="Edit measure" onclick="event.stopPropagation(); window.renameMeasure(${jsArg(m.id)})" class="${isActive ? 'text-white/80 hover:text-white' : 'text-slate-400 hover:text-slate-700'}" title="Edit name, unit and type">
                        <i data-lucide="pencil" class="w-3 h-3"></i>
                    </button>
                    ${measures.length > 1 ? `<button aria-label="Delete measure" onclick="event.stopPropagation(); window.deleteMeasure(${jsArg(m.id)})" class="${isActive ? 'text-white/80 hover:text-white' : 'text-slate-400 hover:text-red-500'}" title="Delete"><i data-lucide="trash-2" class="w-3 h-3"></i></button>` : ''}
                </span>`;
        return `
            <div class="group flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${base}" onclick="window.switchMeasure(${jsArg(m.id)})">
                ${roleDot}
                <button type="button" class="inline-flex items-center gap-1 font-bold text-left" aria-pressed="${isActive}"><span>${escapeHtml(m.name)}</span>
                ${typeAbbr}
                <span class="font-normal">(${count})</span></button>
                ${editControls}
            </div>
        `;
    }).join('') + (readOnly ? '' : `
        <button onclick="window.addMeasure()" class="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100">
            <i data-lucide="plus" class="w-3 h-3"></i> Add Measure
        </button>
    `);

    const label = document.getElementById('active-measure-label');
    if (label) {
        const active = measures.find(m => m.id === activeId) || measures[0];
        label.textContent = measures.length > 1 ? `Adding to: ${active.name}${active.unit ? ' (' + active.unit + ')' : ''}` : '';
    }

    if (typeof lucide !== 'undefined') lucide.createIcons();
}
window.renderMeasureTabs = renderMeasureTabs;

export function renderDataView() {
    const d = state.projectData;
    if (!d) return;

    renderMeasureTabs();
    if (window.renderChart) window.renderChart();
    renderSignalPanel();
    refreshEntryForm();

    const resultsText = document.getElementById('results-text');
    if (resultsText && d.checklist) {
        resultsText.value = d.checklist.results_analysis || '';
    }

    // Operational definition (8A-5)
    const opDefEl = document.getElementById('operational-definition');
    if (opDefEl && d.checklist) {
        opDefEl.value = d.checklist.operational_definition || '';
    }

    // Data collection plan summary and baseline progress
    const planEl = document.getElementById('data-plan-summary');
    if (planEl) {
        const p = d.dataPlan || {};
        const bits = [];
        if (p.source) bits.push(`<strong>From:</strong> ${escapeHtml(p.source)}`);
        if (p.collector) bits.push(`<strong>By:</strong> ${escapeHtml(p.collector)}`);
        if (p.cadence) bits.push(`<strong>Every:</strong> ${escapeHtml(p.cadence)}`);
        if (p.sample) bits.push(`<strong>Sample:</strong> ${escapeHtml(p.sample)}`);
        if (p.start) bits.push(`<strong>Baseline from:</strong> ${escapeHtml(formatUkDate(p.start))}`);
        planEl.innerHTML = (bits.length ? `<p class="text-xs text-slate-600 leading-relaxed">${bits.join(' · ')}</p>`
            : `<p class="text-xs text-slate-400">No data collection plan yet. <button type="button" onclick="window.goToField('checklist','check-opdef')" class="text-indigo-600 hover:underline">Write one on Define &amp; Measure</button> so every point is collected the same way.</p>`)
            + baselineProgressHtml(d);
    }

    renderDataTable();
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

// ==========================================
// 4B. RESULTS & MEASUREMENTS VIEW
// ==========================================

// Simple median helper (does not mutate input).
function _resultsMedian(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const n = sorted.length;
    if (n === 0) return null;
    const mid = Math.floor(n / 2);
    return n % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Groups a measure's chartData by its Phase/Cycle ("grade") field, treating
// the earliest-dated group as "Before" and the latest-dated group as
// "After" — mirrors the pairing logic used by the Before/After chart mode
// in charts.js, so the numbers shown here always match that chart.
function _resultsBeforeAfterStats(chartData) {
    const points = Array.isArray(chartData) ? chartData.filter(p => p && p.date && p.value !== undefined && p.value !== null) : [];
    if (points.length === 0) return { n: 0, beforeMedian: null, afterMedian: null, pctChange: null, singlePhase: false };

    const groups = {};
    points.forEach(p => {
        const key = p.grade || 'Ungrouped';
        if (!groups[key]) groups[key] = [];
        groups[key].push(p);
    });

    const groupKeys = Object.keys(groups);
    const groupOrder = groupKeys
        .map(key => ({ key, minDate: Math.min(...groups[key].map(p => new Date(p.date).getTime())) }))
        .sort((a, b) => a.minDate - b.minDate)
        .map(g => g.key);

    const n = points.length;

    if (groupOrder.length < 2) {
        return { n, beforeMedian: _resultsMedian(points.map(p => Number(p.value))), afterMedian: null, pctChange: null, singlePhase: true };
    }

    const beforeVals = groups[groupOrder[0]].map(p => Number(p.value));
    const afterVals = groups[groupOrder[groupOrder.length - 1]].map(p => Number(p.value));
    const beforeMedian = _resultsMedian(beforeVals);
    const afterMedian = _resultsMedian(afterVals);
    let pctChange = null;
    if (beforeMedian !== null && afterMedian !== null && beforeMedian !== 0) {
        pctChange = ((afterMedian - beforeMedian) / beforeMedian) * 100;
    }
    return { n, beforeMedian, afterMedian, pctChange, singlePhase: false };
}

// Renders a lightweight inline SVG sparkline for a measure's data trend —
// a fast, dependency-free "chart thumbnail" that avoids re-parenting the
// heavier Chart.js instance used on the main Data & SPC page.
function _resultsSparklineSVG(chartData) {
    const points = Array.isArray(chartData)
        ? [...chartData].filter(p => p && p.date && p.value !== undefined && p.value !== null).sort((a, b) => new Date(a.date) - new Date(b.date))
        : [];
    if (points.length < 2) {
        return `<div class="flex items-center justify-center h-16 text-xs text-slate-300">Not enough data yet</div>`;
    }
    const w = 280, h = 64, pad = 6;
    const values = points.map(p => Number(p.value));
    const min = Math.min(...values), max = Math.max(...values);
    const range = (max - min) || 1;
    const stepX = (w - pad * 2) / (points.length - 1);
    const coords = values.map((v, i) => {
        const x = pad + i * stepX;
        const y = h - pad - ((v - min) / range) * (h - pad * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const linePath = `M${coords.join(' L')}`;
    const lastPoint = coords[coords.length - 1].split(',');
    return `
        <svg viewBox="0 0 ${w} ${h}" class="w-full h-16" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <path d="${linePath}" fill="none" stroke="#4f46e5" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
            <circle cx="${lastPoint[0]}" cy="${lastPoint[1]}" r="3" fill="#4f46e5"/>
        </svg>
    `;
}

// Builds the "Results & Measurements" view: one summary card per tracked
// measure (sparkline + auto-computed before/after stats), plus the
// project-level Operational Definition and Results Interpretation
// narratives shown once at the top. Those two fields are currently stored
// globally on the project checklist rather than per-measure — shown once
// here rather than duplicated on every card until/unless the data model
// is migrated to per-measure narratives.
export function renderResultsView() {
    const d = state.projectData;
    const container = document.getElementById('results-measures-container');
    if (!d || !container) return;

    const c = d.checklist || {};
    const opDefEl = document.getElementById('results-view-opdef');
    if (opDefEl) opDefEl.textContent = c.operational_definition || 'Not yet defined — add this on the Data & SPC page.';
    const resultsTextEl = document.getElementById('results-view-narrative');
    if (resultsTextEl) resultsTextEl.textContent = c.results_analysis || 'Not yet written — add this on the Data & SPC page.';

    const measures = Array.isArray(d.measures) ? d.measures : [];
    if (measures.length === 0) {
        container.innerHTML = `<div class="text-center text-slate-400 py-8 text-sm">No measures tracked yet. Add data on the Data & SPC page first.</div>`;
        if (typeof lucide !== 'undefined') lucide.createIcons();
        return;
    }

    container.innerHTML = measures.map(m => {
        const stats = _resultsBeforeAfterStats(m.chartData);
        const sparkline = _resultsSparklineSVG(m.chartData);
        const unit = m.unit || (m.measureType === 'proportion' ? '%' : '');
        const pctDisplay = medianChange(stats.beforeMedian, stats.afterMedian, unit) || '—';
        const med = v => (v === null ? '—' : escapeHtml(withUnit(v, unit)));
        // Whether a rise is good depends on the measure, so infer the wanted
        // direction from where the target sits relative to the baseline median.
        // With no target there's no way to tell, so stay neutral.
        const target = parseFloat(m.chartSettings?.target);
        const before = parseFloat(stats.beforeMedian);
        const wanted = (Number.isFinite(target) && Number.isFinite(before) && target !== before) ? Math.sign(target - before) : 0;
        const pctColor = stats.pctChange === null ? 'text-slate-400'
            : (stats.pctChange === 0 || wanted === 0) ? 'text-slate-600'
            : (Math.sign(stats.pctChange) === wanted ? 'text-emerald-600' : 'text-amber-600');
        const pctTitle = wanted === 0 ? 'Set a target on the Data & SPC page so this can show whether the change is an improvement'
            : (wanted > 0 ? 'Higher is better for this measure (target is above the baseline)' : 'Lower is better for this measure (target is below the baseline)');
        return `
            <div class="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
                <div class="flex justify-between items-start gap-3 mb-3">
                    <div>
                        <h3 class="font-bold text-slate-800 flex items-center gap-2">
                            <i data-lucide="activity" class="w-4 h-4 text-rose-400"></i> ${escapeHtml(m.name || 'Untitled Measure')}
                        </h3>
                        ${m.unit ? `<p class="text-xs text-slate-400 mt-0.5">Unit: ${escapeHtml(m.unit)}</p>` : ''}
                    </div>
                    <button aria-label="View chart: ${escapeHtml(m.name || 'measure')}" onclick="window.switchMeasure(${jsArg(m.id)}); window.router('data');" class="text-xs text-indigo-600 hover:text-indigo-800 font-medium whitespace-nowrap">
                        View chart &rarr;
                    </button>
                </div>
                <div class="bg-slate-50 rounded-lg p-2 mb-3">${sparkline}</div>
                ${!stats.singlePhase ? `<p class="text-[10px] text-slate-400 text-center mb-2">Before = earliest phase in your data &middot; After = latest phase</p>` : ''}
                <div class="grid grid-cols-3 gap-2 text-center">
                    <div class="bg-slate-50 rounded-lg p-2">
                        <div class="text-[10px] uppercase text-slate-400 font-bold">Median Before</div>
                        <div class="text-sm font-bold text-slate-700">${med(stats.beforeMedian)}</div>
                    </div>
                    <div class="bg-slate-50 rounded-lg p-2">
                        <div class="text-[10px] uppercase text-slate-400 font-bold">Median After</div>
                        <div class="text-sm font-bold text-slate-700">${stats.singlePhase ? 'Only one phase' : med(stats.afterMedian)}</div>
                    </div>
                    <div class="bg-slate-50 rounded-lg p-2">
                        <div class="text-[10px] uppercase text-slate-400 font-bold">Change</div>
                        <div class="text-sm font-bold ${pctColor}" title="${pctTitle}">${stats.singlePhase ? '—' : escapeHtml(pctDisplay)}</div>
                    </div>
                </div>
                <p class="text-[11px] text-slate-400 mt-2 text-center">N = ${stats.n} data point${stats.n === 1 ? '' : 's'}${stats.singlePhase ? ' · tag a second Phase/Cycle to compare Before vs After' : ''}</p>
            </div>
        `;
    }).join('');

    if (typeof lucide !== 'undefined') lucide.createIcons();
}
window.renderResultsView = renderResultsView;

// ==========================================
// 5. TEAM VIEW
// ==========================================

export function renderTeam() {
    const d = state.projectData;
    if (!d) return;
    
    const teamContainer = document.getElementById('team-list');
    const logContainer = document.getElementById('leadership-log-list');
    
    if (teamContainer) {
        const members = d.teamMembers || [];
        teamContainer.innerHTML = `
            <header class="flex justify-between items-center mb-6">
                <div>
                    <h1 class="text-2xl font-bold text-slate-800 flex items-center gap-2">
                        <i data-lucide="users-2" class="text-pink-500"></i> Team &amp; Leadership
                    </h1>
                    <p class="text-slate-500 text-sm">Define roles and responsibilities</p>
                </div>
                <button onclick="window.openMemberModal()" class="bg-rcem-purple text-white px-4 py-2 rounded-lg flex items-center gap-2 hover:bg-indigo-700 transition-colors">
                    <i data-lucide="plus" class="w-4 h-4"></i> Add Member
                </button>
            </header>
            
            ${members.length === 0 ? `
                <div class="bg-slate-50 rounded-xl p-8 text-center">
                    <i data-lucide="users" class="w-12 h-12 text-slate-300 mx-auto mb-3"></i>
                    <p class="text-slate-500">No team members yet. Add your QI team above.</p>
                </div>
            ` : `
                <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    ${members.map((m, i) => `
                        <div class="bg-white rounded-xl shadow-sm border border-slate-200 p-4 hover:shadow-md transition-shadow">
                            <div class="flex items-start justify-between">
                                <div class="flex items-center gap-3">
                                    <div class="w-10 h-10 rounded-full bg-gradient-to-br from-pink-400 to-purple-500 text-white flex items-center justify-center font-bold flex-shrink-0">
                                        ${escapeHtml((m.name || '?')[0].toUpperCase())}
                                    </div>
                                    <div>
                                        <div class="font-bold text-slate-800" title="${escapeHtml(m.name || 'Unknown')}">${escapeHtml(m.name || 'Unknown')}</div>
                                        <div class="text-xs text-slate-500">${escapeHtml(m.role || 'No role')}</div>
                                    </div>
                                </div>
                                <div class="flex items-center gap-2 flex-shrink-0">
                                    <button onclick="window.openMemberModal(${i})" class="text-slate-300 hover:text-indigo-500 transition-colors" title="Edit member">
                                        <i data-lucide="pencil" class="w-4 h-4"></i>
                                    </button>
                                    <button onclick="window.deleteMember(${i})" class="text-slate-300 hover:text-red-500 transition-colors" title="Remove member">
                                        <i data-lucide="trash-2" class="w-4 h-4"></i>
                                    </button>
                                </div>
                            </div>
                            ${m.grade ? `<div class="mt-2 text-xs text-slate-600"><span class="font-medium">Grade:</span> ${escapeHtml(m.grade)}</div>` : ''}
                            ${m.responsibilities ? `<div class="mt-1 text-xs text-slate-600"><span class="font-medium">Responsibility:</span> ${escapeHtml(m.responsibilities)}</div>` : ''}
                            ${m.initials ? `<div class="mt-1 text-xs text-slate-400">Initials: ${escapeHtml(m.initials)}</div>` : ''}
                        </div>
                    `).join('')}
                </div>
            `}
        `;
    }

    renderRaci();
    
    if (logContainer) {
        const logs = d.leadershipLogs || [];
        logContainer.innerHTML = `
            <div class="mt-10">
                <header class="flex justify-between items-center mb-6">
                    <div>
                        <h2 class="text-xl font-bold text-slate-800 flex items-center gap-2">
                            <i data-lucide="message-square" class="text-amber-500"></i> Leadership Engagement Log
                        </h2>
                        <p class="text-slate-500 text-sm">Record key communications with senior leadership</p>
                    </div>
                    <button onclick="window.addLeadershipLog()" class="bg-amber-500 text-white px-4 py-2 rounded-lg flex items-center gap-2 hover:bg-amber-600 transition-colors">
                        <i data-lucide="plus" class="w-4 h-4"></i> Add Entry
                    </button>
                </header>
                
                ${logs.length === 0 ? `
                    <div class="bg-slate-50 rounded-xl p-6 text-center">
                        <p class="text-slate-500 text-sm">No leadership engagements logged yet.</p>
                    </div>
                ` : `
                    <div class="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                        <table class="w-full compact-on-phone">
                            <thead class="bg-slate-50">
                                <tr class="text-xs text-slate-500 uppercase">
                                    <th class="px-4 py-3 text-left">Date</th>
                                    <th class="px-4 py-3 text-left">Note / Activity</th>
                                    <th class="px-4 py-3"><span class="sr-only">Actions</span></th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-slate-100">
                                ${logs.map((l, i) => `
                                    <tr class="hover:bg-slate-50">
                                        <td class="px-4 py-3 text-sm font-mono text-slate-600">${formatDate(l.date)}</td>
                                        <td class="px-4 py-3 text-sm text-slate-600">${escapeHtml(l.note || '')}</td>
                                        <td class="px-4 py-3 text-right">
                                            <button onclick="window.deleteLeadershipLog(${i})" aria-label="Delete this log entry" title="Delete" class="text-slate-400 hover:text-red-500">
                                                <i data-lucide="trash-2" class="w-4 h-4"></i>
                                            </button>
                                        </td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                `}
            </div>
        `;
    }
    
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

export function openMemberModal(index = null) {
    const modal = document.getElementById('member-modal');
    if (!modal) return;

    const d = state.projectData;
    const member = index !== null ? (d.teamMembers || [])[index] : null;

    // Update title to reflect add vs edit mode
    const titleEl = modal.querySelector('h3');
    if (titleEl) titleEl.textContent = member ? 'Edit Team Member' : 'Add Team Member';

    document.getElementById('member-index').value = index !== null ? index : '';
    document.getElementById('member-name').value = member?.name || '';
    document.getElementById('member-role').value = member?.role || '';
    document.getElementById('member-grade').value = member?.grade || '';
    document.getElementById('member-resp').value = member?.responsibilities || '';
    document.getElementById('member-init').value = member?.initials || '';

    modal.classList.remove('hidden');
    modal.classList.add('flex');

    // Focus name field
    setTimeout(() => {
        const nameEl = document.getElementById('member-name');
        if (nameEl) nameEl.focus();
    }, 50);
}

export function addLeadershipLog() {
    window.showInputModal(
        'Add Leadership Log Entry',
        [
            { id: 'date',  label: 'Date', type: 'date', required: true },
            { id: 'note',  label: 'Activity / Engagement Note', type: 'textarea', placeholder: 'e.g. Dr Smith approved trolley design at governance meeting', required: true }
        ],
        (data) => {
            if (!state.projectData.leadershipLogs) state.projectData.leadershipLogs = [];
            state.projectData.leadershipLogs.push({ date: data.date, note: data.note });
            if (window.saveData) window.saveData();
            renderTeam();
            showToast('Leadership log added', 'success');
        },
        'Add Entry'
    );
}

export function deleteLeadershipLog(index) {
    window.showConfirmDialog('Delete this leadership log entry?', () => {
        state.projectData.leadershipLogs.splice(index, 1);
        if (window.saveData) window.saveData();
        renderTeam();
        showToast('Log entry deleted', 'info');
    }, 'Delete', 'Delete Log Entry');
}


// ==========================================
// 6. CHANGE IDEAS + PDSA CYCLES
// ==========================================

/** Keep d.pdsa (flat array) in sync — all existing charts/export still work */
function syncPDSAFlat() {
    const d = state.projectData;
    if (!d) return;
    d.pdsa = (d.changeIdeas || []).flatMap(idea => (idea.pdsaCycles || []));
}

export function addChangeIdea() {
    const titleEl = document.getElementById('ci-new-title');
    const descEl  = document.getElementById('ci-new-desc');
    const driverEl = document.getElementById('ci-new-driver');
    const title = titleEl?.value?.trim();
    if (!title) { showToast('Please enter a change idea title', 'error'); return; }

    if (!state.projectData.changeIdeas) state.projectData.changeIdeas = [];
    state.projectData.changeIdeas.push({
        id: 'ci-' + Date.now(),
        title,
        description: descEl?.value?.trim() || '',
        driverLink: driverEl?.value?.trim() || '',
        status: 'active',
        pdsaCycles: []
    });

    if (titleEl) titleEl.value = '';
    if (descEl)  descEl.value = '';
    if (driverEl) driverEl.value = '';

    syncPDSAFlat();
    if (window.saveData) window.saveData();
    renderPDSA();
    showToast('Change idea added', 'success');
}

// Redraws the PDSA page (so status colours update) without collapsing the
// ideas and cycles the user has open.
function rerenderPDSAKeepingOpen() {
    const open = [...document.querySelectorAll('#pdsa-container [id^="cycle-body-"], #pdsa-container [id^="ci-body-"]')]
        .filter(el => !el.classList.contains('hidden')).map(el => el.id);
    const y = window.scrollY;
    renderPDSA();
    open.forEach(id => document.getElementById(id)?.classList.remove('hidden'));
    window.scrollTo(0, y);
}

window.rerenderPDSAKeepingOpen = rerenderPDSAKeepingOpen;

export function updateChangeIdea(ideaIdx, field, value) {
    const idea = state.projectData.changeIdeas?.[ideaIdx];
    if (!idea) return;
    idea[field] = value;
    syncPDSAFlat();
    if (window.saveData) window.saveData();
    if (field === 'status') rerenderPDSAKeepingOpen();
}

export function deleteChangeIdea(ideaIdx) {
    const idea = state.projectData.changeIdeas?.[ideaIdx];
    if (!idea) return;
    const label = idea.title || 'this change idea';
    window.showConfirmDialog(
        `Delete "${label}" and all its PDSA cycles?`,
        () => {
            state.projectData.changeIdeas.splice(ideaIdx, 1);
            syncPDSAFlat();
            if (window.saveData) window.saveData();
            renderPDSA();
            showToast('Change idea deleted', 'info');
        },
        'Delete', 'Delete Change Idea'
    );
}

export function addCycleToIdea(ideaIdx) {
    const titleEl = document.getElementById(`ci-cycle-title-${ideaIdx}`);
    const startEl = document.getElementById(`ci-cycle-start-${ideaIdx}`);
    const ownerEl = document.getElementById(`ci-cycle-owner-${ideaIdx}`);
    const tmplEl  = document.getElementById(`ci-cycle-tmpl-${ideaIdx}`);
    const title   = titleEl?.value?.trim();
    if (!title) { showToast('Please enter a cycle title', 'error'); return; }

    const idea = state.projectData.changeIdeas?.[ideaIdx];
    if (!idea) return;
    if (!idea.pdsaCycles) idea.pdsaCycles = [];

    // Apply template plan text if selected
    const CYCLE_TEMPLATES = {
        education: { plan: 'Deliver a focused education session to the target staff group explaining the change and expected benefits. Gather attendance records.', prediction: 'Following education, compliance with the target behaviour will increase by at least 20% in the subsequent audit cycle.' },
        audit:     { plan: 'Conduct a prospective audit of [N] consecutive cases against the standard. Use the agreed data collection tool.', prediction: 'Feeding the audit result back to the team at the next meeting will raise compliance by at least 10 percentage points over the following fortnight; the effect will fade without a further change. (Collecting the baseline itself is not a PDSA cycle.)' },
        checklist: { plan: 'Introduce a one-page process checklist at the point of care and trial with the next 10 eligible patients or episodes.', prediction: 'Completion rates will improve as the checklist acts as a cognitive prompt for the required steps.' },
        reminder:  { plan: 'Design and place a visual reminder (poster, badge card, or screen saver) in the clinical area. Record whether staff notice or reference it.', prediction: 'Visibility of the reminder will prompt behaviour change for at least 30% of staff during the trial period.' },
        protocol:  { plan: 'Draft an updated SOP/protocol and share for peer review. Pilot the revised protocol with the next 5 eligible cases.', prediction: 'A clear, accessible protocol will reduce variation in practice and improve compliance with the intended standard.' }
    };
    const tmpl = CYCLE_TEMPLATES[tmplEl?.value] || {};

    idea.pdsaCycles.push({
        title,
        startDate: startEl?.value || '',
        start:     startEl?.value || '',
        owner:     ownerEl?.value || '',
        status:    'planning',
        plan:      tmpl.plan || '',
        desc:      tmpl.plan || '',
        prediction: tmpl.prediction || '',
        do: '', study: '', act: '', actDecision: ''
    });

    if (titleEl)  titleEl.value = '';
    if (startEl)  startEl.value = '';
    if (tmplEl)   tmplEl.value = '';

    syncPDSAFlat();
    if (window.saveData) window.saveData();
    renderPDSA();
    showToast('PDSA cycle added', 'success');
    // Re-open the idea's cycle list after render
    setTimeout(() => {
        const body = document.getElementById(`ci-body-${ideaIdx}`);
        if (body && body.classList.contains('hidden')) body.classList.remove('hidden');
    }, 50);
}

export function updateCycleInIdea(ideaIdx, cycleIdx, field, value) {
    const cycle = state.projectData.changeIdeas?.[ideaIdx]?.pdsaCycles?.[cycleIdx];
    if (!cycle) return;
    cycle[field] = value;
    if (field === 'plan') cycle.desc = value;
    if (field === 'startDate') cycle.start = value;
    syncPDSAFlat();
    if (window.saveData) window.saveData();
    if (field === 'status' || field === 'actDecision') rerenderPDSAKeepingOpen();
    if (field === 'title') {
        const row = document.getElementById(`cycle-body-ci-${ideaIdx}-${cycleIdx}`)?.previousElementSibling?.querySelector('.break-words');
        if (row) row.textContent = value || `Cycle ${cycleIdx + 1}`;
    }
}

window.moveCycleInIdea = function(ideaIdx, cycleIdx, step) {
    const cycles = state.projectData.changeIdeas?.[ideaIdx]?.pdsaCycles;
    const to = cycleIdx + step;
    if (!cycles || state.isReadOnly || to < 0 || to >= cycles.length) return;
    [cycles[cycleIdx], cycles[to]] = [cycles[to], cycles[cycleIdx]];
    syncPDSAFlat();
    if (window.saveData) window.saveData();
    renderPDSA();
    // Open the cycle that moved, in its new place.
    document.getElementById(`cycle-body-ci-${ideaIdx}-${to}`)?.classList.remove('hidden');
    document.getElementById(`cycle-title-ci-${ideaIdx}-${to}`)?.scrollIntoView({ block: 'center' });
};

export function deleteCycleFromIdea(ideaIdx, cycleIdx) {
    window.showConfirmDialog('Delete this PDSA cycle? All notes will be lost.', () => {
        state.projectData.changeIdeas[ideaIdx].pdsaCycles.splice(cycleIdx, 1);
        syncPDSAFlat();
        if (window.saveData) window.saveData();
        renderPDSA();
        showToast('PDSA cycle deleted', 'info');
    }, 'Delete Cycle', 'Delete PDSA Cycle');
}

window.toggleIdeaBody = function(ideaIdx) {
    const body = document.getElementById(`ci-body-${ideaIdx}`);
    const icon = document.getElementById(`ci-toggle-icon-${ideaIdx}`);
    if (!body) return;
    body.classList.toggle('hidden');
    if (icon) icon.style.transform = body.classList.contains('hidden') ? 'rotate(-90deg)' : '';
};

window.toggleAddCycleForm = function(ideaIdx) {
    const form = document.getElementById(`ci-add-cycle-form-${ideaIdx}`);
    if (!form) return;
    form.classList.toggle('hidden');
    if (!form.classList.contains('hidden')) {
        document.getElementById(`ci-cycle-title-${ideaIdx}`)?.focus();
    }
};

/**
 * Flat, cross-idea view of every PDSA cycle in the project in one table —
 * lets Jake review all cycles across all change ideas without opening each
 * idea card individually. Mirrors the stakeholder Matrix/List toggle
 * pattern (`toggleStakeView`): swaps the same container's contents and
 * offers a button back to the grouped-by-idea view.
 */
export function renderAllPDSACycles() {
    const d = state.projectData;
    if (!d) return;
    const container = document.getElementById('pdsa-container');
    if (!container) return;

    const ideas = d.changeIdeas || [];
    const rows = [];
    ideas.forEach((idea, ideaIdx) => {
        (idea.pdsaCycles || []).forEach((cycle, cycleIdx) => {
            rows.push({ idea, ideaIdx, cycle, cycleIdx });
        });
    });
    // Most recent first; cycles without a date sort to the bottom.
    rows.sort((a, b) => {
        const ad = a.cycle.startDate || a.cycle.start || '';
        const bd = b.cycle.startDate || b.cycle.start || '';
        if (!ad && !bd) return 0;
        if (!ad) return 1;
        if (!bd) return -1;
        return bd.localeCompare(ad);
    });

    const statusColors = { planning: 'bg-blue-100 text-blue-700', doing: 'bg-emerald-100 text-emerald-700', studying: 'bg-amber-100 text-amber-700', acting: 'bg-purple-100 text-purple-700', complete: 'bg-slate-100 text-slate-600', abandoned: 'bg-red-100 text-red-700' };

    container.innerHTML = `
        <div class="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
            <header class="flex justify-between items-center mb-6 flex-wrap gap-2">
                <div>
                    <h2 class="text-xl font-bold text-slate-800 flex items-center gap-2">
                        <i data-lucide="list-checks" class="text-indigo-500"></i> All PDSA Cycles
                    </h2>
                    <p class="text-slate-500 text-sm">Every cycle across every change idea, newest first — ${rows.length} cycle${rows.length !== 1 ? 's' : ''} across ${ideas.length} idea${ideas.length !== 1 ? 's' : ''}</p>
                </div>
                <button onclick="window.R.renderPDSA()" class="bg-slate-100 text-slate-700 px-3 py-1.5 rounded text-sm flex items-center gap-1">
                    <i data-lucide="layout-grid" class="w-4 h-4"></i> Grouped by Idea
                </button>
            </header>

            ${rows.length === 0 ? `
                <p class="text-slate-500 text-center py-8">No PDSA cycles added yet — add a change idea, then add cycles to it, to see them listed here.</p>
            ` : `
                <div class="overflow-x-auto">
                    <table class="w-full text-sm">
                        <thead class="bg-slate-50">
                            <tr class="text-xs text-slate-500 uppercase">
                                <th class="px-4 py-3 text-left">Cycle</th>
                                <th class="px-4 py-3 text-left">Change Idea</th>
                                <th class="px-4 py-3 text-left">Start Date</th>
                                <th class="px-4 py-3 text-left">Owner</th>
                                <th class="px-4 py-3 text-left">Status</th>
                                <th class="px-4 py-3"><span class="sr-only">Actions</span></th>
                            </tr>
                        </thead>
                        <tbody class="divide-y divide-slate-100">
                            ${rows.map(({ idea, ideaIdx, cycle, cycleIdx }) => {
                                const statusCls = statusColors[cycle.status] || statusColors.planning;
                                return `
                                    <tr class="hover:bg-slate-50">
                                        <td class="px-4 py-3 font-medium text-slate-800">${escapeHtml(cycle.title || 'Untitled cycle')}</td>
                                        <td class="px-4 py-3 text-slate-500">${escapeHtml(idea.title || 'Untitled idea')}</td>
                                        <td class="px-4 py-3 text-slate-500">${escapeHtml(cycle.startDate || cycle.start || '—')}</td>
                                        <td class="px-4 py-3 text-slate-500">${escapeHtml(cycle.owner || '—')}</td>
                                        <td class="px-4 py-3"><span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold ${statusCls}">${escapeHtml(cycle.status || 'planning')}</span></td>
                                        <td class="px-4 py-3 text-right">
                                            <button onclick="window.R.renderPDSA(); setTimeout(() => { const b = document.getElementById('ci-body-${ideaIdx}'); if (b) b.classList.remove('hidden'); document.getElementById('ci-card-${ideaIdx}')?.scrollIntoView({behavior: (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'), block:'center'}); }, 50)" class="text-indigo-600 hover:text-indigo-800 text-xs font-bold">
                                                View in idea →
                                            </button>
                                        </td>
                                    </tr>
                                `;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
            `}
        </div>
    `;

    if (typeof lucide !== 'undefined') lucide.createIcons();
}

export function renderPDSA() {
    const d = state.projectData;
    if (!d) return;
    const container = document.getElementById('pdsa-container');
    if (!container) return;

    // Ensure changeIdeas initialised
    if (!Array.isArray(d.changeIdeas)) d.changeIdeas = [];

    const ideas   = d.changeIdeas;
    const members = d.teamMembers || [];
    const driverChanges = d.drivers?.changes || [];

    container.innerHTML = `
        <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">

            <!-- ── LEFT PANEL: add change idea ── -->
            <div class="bg-white p-5 rounded-xl shadow-sm border border-slate-200 h-fit">
                <h3 class="font-bold text-lg text-slate-800 mb-1 flex items-center gap-2">
                    <i data-lucide="lightbulb" class="w-5 h-5 text-amber-500"></i>
                    New Change Idea
                </h3>
                <p class="text-xs text-slate-500 mb-4 leading-relaxed">Each change idea groups the PDSA cycles used to test it. Add one idea per distinct intervention.</p>
                <div class="space-y-3">
                    <div>
                        <label class="block text-xs font-bold text-slate-500 uppercase mb-1">Idea Title <span class="text-red-400">*</span></label>
                        <input id="ci-new-title" class="w-full p-2 border rounded text-sm" placeholder="e.g. Staff education session on sepsis bundle">
                    </div>
                    <div>
                        <label class="block text-xs font-bold text-slate-500 uppercase mb-1">Description <span class="font-normal text-slate-400">(optional)</span></label>
                        <textarea id="ci-new-desc" class="w-full p-2 border rounded text-sm" rows="2" placeholder="What change are you making and why?"></textarea>
                    </div>
                    ${driverChanges.length > 0 ? `
                    <div>
                        <label class="block text-xs font-bold text-slate-500 uppercase mb-1">Linked Driver Change <span class="font-normal text-slate-400">(optional)</span></label>
                        <select id="ci-new-driver" aria-label="Driver this change idea addresses" class="w-full p-2 border rounded text-sm">
                            <option value="">— Select from driver diagram —</option>
                            ${driverChanges.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
                        </select>
                    </div>` : `<input id="ci-new-driver" type="hidden" value="">`}
                    <button onclick="window.addChangeIdea()" class="w-full bg-rcem-purple text-white py-2 rounded-lg font-bold hover:bg-indigo-700 transition-colors flex items-center justify-center gap-2">
                        <i data-lucide="plus" class="w-4 h-4"></i> Add Change Idea
                    </button>
                    ${window.hasAI && window.hasAI() ? `
                    <button onclick="window.aiGeneratePDSA()" id="btn-ai-pdsa" class="w-full border border-purple-200 text-purple-700 py-2 rounded-lg font-bold hover:bg-purple-50 transition-colors flex items-center justify-center gap-2">
                        <i data-lucide="sparkles" class="w-4 h-4"></i> AI Draft Idea
                    </button>` : ''}
                </div>

                <!-- Quick resource link -->
                <div class="mt-5 pt-4 border-t border-slate-100">
                    <p class="text-xs font-bold text-slate-500 uppercase mb-2">QI Resources</p>
                    <div class="space-y-1.5">
                        <a href="https://www.ihi.org/library/model-for-improvement/testing-changes" target="_blank" rel="noopener" class="flex items-center gap-2 min-h-[24px] text-xs text-indigo-600 hover:text-indigo-800 hover:underline">
                            <i data-lucide="external-link" class="w-3 h-3 flex-shrink-0"></i> IHI — Testing Changes with PDSA
                        </a>
                        <a href="https://awsem.co.uk/outside-the-ed/quality-improvement/" target="_blank" rel="noopener" class="flex items-center gap-2 min-h-[24px] text-xs text-indigo-600 hover:text-indigo-800 hover:underline">
                            <i data-lucide="external-link" class="w-3 h-3 flex-shrink-0"></i> AWSEM — EM QI Hub
                        </a>
                        <a href="https://rcem.ac.uk/wp-content/uploads/2025/11/SLO11-Participate-in-and-promote-activity-to-improve-the-quality-and-safety-of-patient-care.pdf" target="_blank" rel="noopener" class="flex items-center gap-2 min-h-[24px] text-xs text-indigo-600 hover:text-indigo-800 hover:underline">
                            <i data-lucide="external-link" class="w-3 h-3 flex-shrink-0"></i> RCEM SLO 11 Guidance
                        </a>
                    </div>
                </div>
            </div>

            <!-- ── RIGHT PANEL: change idea cards ── -->
            <div class="lg:col-span-2 space-y-4">
                <!-- header row -->
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <span class="font-bold text-slate-700">${ideas.length} change idea${ideas.length !== 1 ? 's' : ''}</span>
                        <span class="text-slate-400 mx-1">·</span>
                        <span class="text-sm text-slate-500">${(d.pdsa||[]).length} PDSA cycle${(d.pdsa||[]).length !== 1 ? 's' : ''} total</span>
                    </div>
                    <div class="flex items-center gap-2">
                        <button onclick="window.renderAllPDSACycles()" class="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-200 transition-colors">
                            <i data-lucide="list-checks" class="w-3.5 h-3.5"></i> All Cycles
                        </button>
                        <button onclick="window.showTemplatesModal()" class="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200 rounded-lg hover:bg-amber-100 transition-colors">
                            <i data-lucide="layout-template" class="w-3.5 h-3.5"></i> Templates
                        </button>
                        <button onclick="window.showLearnPanel()" class="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg hover:bg-indigo-100 transition-colors">
                            <i data-lucide="graduation-cap" class="w-3.5 h-3.5"></i> Learn
                        </button>
                    </div>
                </div>

                ${ideas.length === 0 ? `
                <div class="bg-slate-50 rounded-xl p-10 text-center border-2 border-dashed border-slate-200">
                    <i data-lucide="lightbulb" class="w-12 h-12 text-slate-300 mx-auto mb-3"></i>
                    <p class="font-semibold text-slate-500 mb-1">No change ideas yet</p>
                    <p class="text-sm text-slate-400">Add your first change idea on the left, then add PDSA cycles within it to test the change iteratively.</p>
                    <button onclick="window.showTemplatesModal()" class="mt-4 inline-flex items-center gap-2 px-4 py-2 text-sm font-bold bg-amber-500 text-white rounded-lg hover:bg-amber-600 transition-colors">
                        <i data-lucide="layout-template" class="w-4 h-4"></i> Start from a Clinical Template
                    </button>
                </div>` : ideas.map((idea, ideaIdx) => {
                    const cycles     = idea.pdsaCycles || [];
                    const cycleCount = cycles.length;
                    const progress   = Math.min(cycleCount, 3);
                    const progressPct = Math.round((progress / 3) * 100);
                    const progressLabel = cycleCount >= 3 ? '✓ 3 or more cycles: shows iterative testing' : `${cycleCount}/3 cycles: ${3 - cycleCount} more to show iterative testing`;

                    const statusColors = { active: 'bg-emerald-100 text-emerald-700', planning: 'bg-blue-100 text-blue-700', completed: 'bg-slate-100 text-slate-600', abandoned: 'bg-red-100 text-red-700' };
                    const statusCls = statusColors[idea.status] || statusColors.active;

                    return `
                    <div class="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden" id="ci-card-${ideaIdx}">

                        <!-- Idea header -->
                        <div class="px-5 py-4 bg-gradient-to-r from-slate-50 to-white border-b border-slate-100">
                            <div class="flex items-start gap-3">
                                <div class="w-8 h-8 rounded-full bg-rcem-purple text-white flex items-center justify-center text-sm font-black flex-shrink-0 mt-0.5">${ideaIdx + 1}</div>
                                <div class="flex-1 min-w-0">
                                    <div class="flex items-center gap-2 flex-wrap">
                                        <textarea rows="1" aria-label="Title of change idea ${ideaIdx + 1}"
                                            onkeydown="if(event.key==='Enter'){event.preventDefault();this.blur()}"
                                            onchange="window.updateChangeIdea(${ideaIdx}, 'title', this.value.replace(/\\s*\\n\\s*/g, ' '))"
                                            class="title-box font-bold text-slate-800 bg-transparent border-0 border-b-2 border-transparent hover:border-slate-300 focus:border-rcem-purple outline-none transition-colors flex-1 min-w-[10rem] text-sm"
                                            placeholder="Change idea title">${escapeHtml(idea.title || '')}</textarea>
                                        <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold ${statusCls}">
                                            <select aria-label="Status of this change idea" onchange="window.updateChangeIdea(${ideaIdx}, 'status', this.value)"
                                                class="bg-transparent border-0 outline-none text-xs font-bold cursor-pointer">
                                                <option value="active" ${idea.status==='active'?'selected':''}>Active</option>
                                                <option value="planning" ${idea.status==='planning'?'selected':''}>Planning</option>
                                                <option value="completed" ${idea.status==='completed'?'selected':''}>Completed</option>
                                                <option value="abandoned" ${idea.status==='abandoned'?'selected':''}>Abandoned</option>
                                            </select>
                                        </span>
                                        ${idea.driverLink ? `<span class="text-xs bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded-full border border-indigo-100 truncate max-w-[160px]" title="${escapeHtml(idea.driverLink)}">
                                            <i data-lucide="git-branch" class="w-3 h-3 inline-block mr-0.5"></i>${escapeHtml(idea.driverLink)}</span>` : ''}
                                    </div>
                                    ${idea.description ? `<p class="text-xs text-slate-500 mt-1 leading-relaxed">${escapeHtml(idea.description)}</p>` : ''}

                                    <!-- Progress bar towards 3-cycle excellence threshold -->
                                    <div class="mt-2 flex items-center gap-2">
                                        <div class="flex-1 bg-slate-100 rounded-full h-1.5 overflow-hidden">
                                            <div class="h-1.5 rounded-full transition-all duration-500 ${cycleCount >= 3 ? 'bg-emerald-500' : 'bg-rcem-purple'}" style="width:${progressPct}%"></div>
                                        </div>
                                        <span class="text-[10px] ${cycleCount >= 3 ? 'text-emerald-600 font-bold' : 'text-slate-400'} whitespace-nowrap">${progressLabel}</span>
                                    </div>
                                </div>
                                <div class="flex items-center gap-1 flex-shrink-0">
                                    <button onclick="window.toggleIdeaBody(${ideaIdx})" class="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors" title="${cycleCount} cycle${cycleCount !== 1 ? 's' : ''}">
                                        <i data-lucide="chevron-down" id="ci-toggle-icon-${ideaIdx}" class="w-4 h-4 transition-transform"></i>
                                    </button>
                                    <button onclick="window.deleteChangeIdea(${ideaIdx})" class="p-1.5 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors" title="Delete change idea">
                                        <i data-lucide="trash-2" class="w-4 h-4"></i>
                                    </button>
                                </div>
                            </div>
                        </div>

                        <!-- Cycles body (collapsible) -->
                        <div id="ci-body-${ideaIdx}">

                            ${cycles.length === 0 ? `
                            <div class="px-5 py-6 text-center bg-slate-50/50">
                                <p class="text-sm text-slate-400">No PDSA cycles yet.</p>
                                <p class="text-xs text-slate-400 mt-0.5">Add your first cycle below to start testing this change.</p>
                            </div>` : cycles.map((p, cycleIdx) => {
                                const cStatusCls = { planning:'bg-slate-200 text-slate-600', doing:'bg-blue-100 text-blue-700', studying:'bg-amber-100 text-amber-700', acting:'bg-orange-100 text-orange-700', complete:'bg-emerald-100 text-emerald-700' };
                                const sCls = cStatusCls[p.status] || 'bg-slate-100 text-slate-500';
                                const autoDec  = pdsaDecision(p);
                                const decColors = { adopted:'bg-emerald-100 text-emerald-700', adapted:'bg-blue-100 text-blue-700', abandoned:'bg-red-100 text-red-700', ongoing:'bg-amber-100 text-amber-700', '':'bg-slate-100 text-slate-500' };
                                const dCls = decColors[autoDec] || decColors[''];
                                const pfx = `ci-${ideaIdx}-${cycleIdx}`;
                                return `
                                <div class="border-t border-slate-100">
                                    <!-- Cycle mini-header (always visible) -->
                                    <div class="px-5 py-3 flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1 cursor-pointer hover:bg-slate-50 transition-colors" onclick="document.getElementById('cycle-body-${pfx}').classList.toggle('hidden'); this.querySelector('.cycle-chevron').classList.toggle('rotate-180'); this.querySelector('.cycle-toggle').setAttribute('aria-expanded', String(!document.getElementById('cycle-body-${pfx}').classList.contains('hidden')))">
                                        <span class="w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center text-xs font-bold flex-shrink-0">${cycleIdx + 1}</span>
                                        <button type="button" class="cycle-toggle flex-1 min-w-[8rem] text-left font-medium text-sm text-slate-700 break-words" aria-expanded="false">${escapeHtml(p.title || 'Cycle ' + (cycleIdx + 1))}</button>
                                        <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold ${sCls}">${escapeHtml(p.status || 'planning')}</span>
                                        ${p.startDate || p.start ? `<span class="text-xs text-slate-400">${formatDate(p.startDate || p.start)}</span>` : ''}
                                        ${autoDec ? `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold ${dCls}">${escapeHtml(autoDec)}</span>` : ''}
                                        <i data-lucide="chevron-down" class="w-4 h-4 text-slate-300 cycle-chevron transition-transform flex-shrink-0"></i>
                                        <button onclick="event.stopPropagation(); window.deleteCycleFromIdea(${ideaIdx}, ${cycleIdx})" class="p-1 text-slate-300 hover:text-red-400 transition-colors rounded flex-shrink-0" title="Delete cycle">
                                            <i data-lucide="x" class="w-3.5 h-3.5"></i>
                                        </button>
                                    </div>

                                    <!-- Cycle body (collapsible P/D/S/A) -->
                                    <div id="cycle-body-${pfx}" class="hidden px-5 pb-5">
                                        <div class="flex items-end gap-2 mt-1 mb-3 mobile-keep">
                                            <div class="flex-1 min-w-0">
                                                <label for="cycle-title-${pfx}" class="text-[10px] font-bold uppercase text-slate-400 mb-0.5 block">Cycle title</label>
                                                <input id="cycle-title-${pfx}" value="${escapeHtml(p.title || '')}" placeholder="Cycle ${cycleIdx + 1}"
                                                    onchange="window.updateCycleInIdea(${ideaIdx}, ${cycleIdx}, 'title', this.value)" class="w-full p-1.5 border rounded text-sm">
                                            </div>
                                            ${cycles.length > 1 ? `
                                            <button aria-label="Move this cycle earlier" title="Move earlier" ${cycleIdx === 0 ? 'disabled' : ''} onclick="window.moveCycleInIdea(${ideaIdx}, ${cycleIdx}, -1)" class="p-2 border border-slate-200 rounded text-slate-600 hover:bg-slate-50 disabled:opacity-30"><i data-lucide="arrow-up" class="w-4 h-4"></i></button>
                                            <button aria-label="Move this cycle later" title="Move later" ${cycleIdx === cycles.length - 1 ? 'disabled' : ''} onclick="window.moveCycleInIdea(${ideaIdx}, ${cycleIdx}, 1)" class="p-2 border border-slate-200 rounded text-slate-600 hover:bg-slate-50 disabled:opacity-30"><i data-lucide="arrow-down" class="w-4 h-4"></i></button>` : ''}
                                        </div>
                                        <!-- Status + Owner + Date row -->
                                        <div class="grid grid-cols-3 gap-2 mb-3 mt-1">
                                            <div>
                                                <label class="text-[10px] font-bold uppercase text-slate-400 mb-0.5 block">Status</label>
                                                <select aria-label="Status of this PDSA cycle" onchange="window.updateCycleInIdea(${ideaIdx}, ${cycleIdx}, 'status', this.value)"
                                                    class="w-full p-1.5 border rounded text-xs">
                                                    <option value="planning" ${p.status==='planning'?'selected':''}>Planning</option>
                                                    <option value="doing" ${p.status==='doing'?'selected':''}>Doing</option>
                                                    <option value="studying" ${p.status==='studying'?'selected':''}>Studying</option>
                                                    <option value="acting" ${p.status==='acting'?'selected':''}>Acting</option>
                                                    <option value="complete" ${p.status==='complete'?'selected':''}>Complete</option>
                                                </select>
                                            </div>
                                            <div>
                                                <label class="text-[10px] font-bold uppercase text-slate-400 mb-0.5 block">Owner</label>
                                                <select onchange="window.updateCycleInIdea(${ideaIdx}, ${cycleIdx}, 'owner', this.value)"
                                                    class="w-full p-1.5 border rounded text-xs">
                                                    <option value="">No owner</option>
                                                    ${members.map(m => `<option value="${escapeHtml(m.name)}" ${p.owner===m.name?'selected':''}>${escapeHtml(m.name)}</option>`).join('')}
                                                </select>
                                            </div>
                                            <div>
                                                <label class="text-[10px] font-bold uppercase text-slate-400 mb-0.5 block">Start Date</label>
                                                <input type="date" value="${escapeHtml(p.startDate||p.start||'')}"
                                                    onchange="window.updateCycleInIdea(${ideaIdx}, ${cycleIdx}, 'startDate', this.value)"
                                                    class="w-full p-1.5 border rounded text-xs">
                                            </div>
                                        </div>
                                        <!-- P/D/S/A fields -->
                                        <div class="space-y-2">
                                            <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
                                                <div>
                                                    <label class="text-xs font-bold text-blue-600 flex items-center gap-1 mb-0.5">
                                                        <span class="w-4 h-4 rounded-full bg-blue-100 flex items-center justify-center text-[10px]">P</span> Plan
                                                    </label>
                                                    <textarea onchange="window.updateCycleInIdea(${ideaIdx}, ${cycleIdx}, 'plan', this.value)"
                                                        class="grow-box w-full p-2 bg-blue-50/50 border border-blue-100 rounded text-sm min-h-[70px]"
                                                        placeholder="What specific change are you testing? Who, what, when, where?">${escapeHtml(p.plan||p.desc||'')}</textarea>
                                                </div>
                                                <div>
                                                    <label class="text-xs font-bold text-sky-600 flex items-center gap-1 mb-0.5">
                                                        <span class="w-4 h-4 rounded-full bg-sky-100 flex items-center justify-center text-[10px]">P</span> Prediction <span class="text-red-400">*</span>
                                                        <span class="text-[9px] font-normal text-sky-400 normal-case">(the EM QIAT asks for it)</span>
                                                    </label>
                                                    <textarea onchange="window.updateCycleInIdea(${ideaIdx}, ${cycleIdx}, 'prediction', this.value)"
                                                        class="grow-box w-full p-2 bg-sky-50/50 border ${String(p.prediction||'').trim() ? 'border-sky-200' : 'border-amber-300'} rounded text-sm min-h-[70px]"
                                                        placeholder="A number and a reason: e.g. screening on that desk will reach 50% because the prompt removes the need to remember.">${escapeHtml(p.prediction||'')}</textarea>
                                                    ${/^\s*(it|things?|compliance|this)?\s*(will|should)\s+(improve|get better|increase|go up|help)\s*\.?\s*$/i.test(p.prediction||'') ? '<p class="text-[11px] text-amber-700 mt-1">"It will improve" is a hope, not a prediction. Say by how much and why, so the Study step can test it.</p>' : ''}
                                                </div>
                                            </div>
                                            <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
                                                <div>
                                                    <label class="text-xs font-bold text-amber-600 flex items-center gap-1 mb-0.5">
                                                        <span class="w-4 h-4 rounded-full bg-amber-100 flex items-center justify-center text-[10px]">D</span> Do
                                                    </label>
                                                    <textarea onchange="window.updateCycleInIdea(${ideaIdx}, ${cycleIdx}, 'do', this.value)"
                                                        class="grow-box w-full p-2 bg-amber-50/50 border border-amber-100 rounded text-sm min-h-[70px]"
                                                        placeholder="What actually happened? Any deviations from the plan?">${escapeHtml(p.do||'')}</textarea>
                                                </div>
                                                <div>
                                                    <label class="text-xs font-bold text-purple-600 flex items-center gap-1 mb-0.5">
                                                        <span class="w-4 h-4 rounded-full bg-purple-100 flex items-center justify-center text-[10px]">S</span> Study
                                                    </label>
                                                    <textarea onchange="window.updateCycleInIdea(${ideaIdx}, ${cycleIdx}, 'study', this.value)"
                                                        class="grow-box w-full p-2 bg-purple-50/50 border border-purple-100 rounded text-sm min-h-[70px]"
                                                        placeholder="Did the results match your prediction? What did you learn?">${escapeHtml(p.study||'')}</textarea>
                                                </div>
                                            </div>
                                            <div>
                                                <div class="flex items-center justify-between mb-0.5">
                                                    <label class="text-xs font-bold text-emerald-600 flex items-center gap-1">
                                                        <span class="w-4 h-4 rounded-full bg-emerald-100 flex items-center justify-center text-[10px]">A</span> Act
                                                        <span class="text-[9px] font-normal text-emerald-400 normal-case">— Adopt / Adapt / Abandon</span>
                                                    </label>
                                                    <select onchange="window.updateCycleInIdea(${ideaIdx}, ${cycleIdx}, 'actDecision', this.value)"
                                                        class="text-xs border rounded px-1.5 py-0.5 ${dCls}">
                                                        <option value="" ${!autoDec?'selected':''}>— Decision —</option>
                                                        <option value="adopted"  ${autoDec==='adopted'?'selected':''}>Adopted</option>
                                                        <option value="adapted"  ${autoDec==='adapted'?'selected':''}>Adapted</option>
                                                        <option value="abandoned" ${autoDec==='abandoned'?'selected':''}>Abandoned</option>
                                                        <option value="ongoing"  ${autoDec==='ongoing'?'selected':''}>Ongoing</option>
                                                    </select>
                                                </div>
                                                <textarea onchange="window.updateCycleInIdea(${ideaIdx}, ${cycleIdx}, 'act', this.value)"
                                                    class="grow-box w-full p-2 bg-emerald-50/50 border border-emerald-100 rounded text-sm min-h-[60px]"
                                                    placeholder="Will you ADOPT, ADAPT, or ABANDON this change? Why? What is your next cycle?">${escapeHtml(p.act||'')}</textarea>
                                                ${autoDec === 'adopted' ? `<p class="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2 py-1 mt-1"><strong>Adopted? Scale it up.</strong> The next cycle tests the same change bigger: more shifts, the whole week, a second area. Keep the measure running so the run chart shows whether the gain holds.</p>` : autoDec === 'abandoned' ? `<p class="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded px-2 py-1 mt-1">Abandoning a change is a result, not a failure: record what you learned and pick the next idea from the driver diagram.</p>` : ''}
                                            </div>
                                        </div>
                                    </div>
                                </div>`;
                            }).join('')}

                            <!-- Add cycle button + inline form -->
                            <div class="border-t border-slate-100 px-5 py-3">
                                <button onclick="window.toggleAddCycleForm(${ideaIdx})"
                                    class="flex items-center gap-1.5 text-sm font-bold text-rcem-purple hover:text-indigo-700 transition-colors">
                                    <i data-lucide="plus-circle" class="w-4 h-4"></i> Add PDSA Cycle
                                </button>

                                <!-- Inline add-cycle form -->
                                <div id="ci-add-cycle-form-${ideaIdx}" class="hidden mt-3 p-4 bg-indigo-50/50 rounded-lg border border-indigo-100 space-y-2">
                                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                        <div class="sm:col-span-3">
                                            <label class="text-[10px] font-bold uppercase text-slate-500 mb-0.5 block">Cycle Template <span class="font-normal text-slate-400">(optional)</span></label>
                                            <select id="ci-cycle-tmpl-${ideaIdx}" class="w-full p-1.5 border rounded text-xs bg-white">
                                                <option value="">— Start blank —</option>
                                                <option value="education">Staff education session</option>
                                                <option value="audit">Audit &amp; feedback cycle</option>
                                                <option value="checklist">Process checklist</option>
                                                <option value="reminder">Visual reminder / prompt</option>
                                                <option value="protocol">Protocol / SOP update</option>
                                            </select>
                                        </div>
                                        <div class="sm:col-span-3">
                                            <label class="text-[10px] font-bold uppercase text-slate-500 mb-0.5 block">Cycle Title <span class="text-red-400">*</span></label>
                                            <input id="ci-cycle-title-${ideaIdx}" class="w-full p-1.5 border rounded text-xs bg-white" placeholder="e.g. Test with 5 patients">
                                        </div>
                                        <div>
                                            <label class="text-[10px] font-bold uppercase text-slate-500 mb-0.5 block">Start Date</label>
                                            <input id="ci-cycle-start-${ideaIdx}" type="date" class="w-full p-1.5 border rounded text-xs bg-white">
                                        </div>
                                        <div>
                                            <label class="text-[10px] font-bold uppercase text-slate-500 mb-0.5 block">Owner</label>
                                            <select id="ci-cycle-owner-${ideaIdx}" class="w-full p-1.5 border rounded text-xs bg-white">
                                                <option value="">No owner</option>
                                                ${members.map(m => `<option value="${escapeHtml(m.name)}">${escapeHtml(m.name)}</option>`).join('')}
                                            </select>
                                        </div>
                                        <div class="flex items-end">
                                            <button onclick="window.addCycleToIdea(${ideaIdx})"
                                                class="w-full py-1.5 bg-rcem-purple text-white text-xs font-bold rounded hover:bg-indigo-700 transition-colors">
                                                Add Cycle
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>`;
                }).join('')}
            </div>
        </div>
    `;

    if (typeof lucide !== 'undefined') lucide.createIcons();
}

// Kept for backward compatibility (onboarding.js + other callers write to d.pdsa directly)
export function addPDSA() {
    const title = document.getElementById('pdsa-title')?.value;
    if (!title) { showToast('Please enter a cycle title', 'error'); return; }
    const d = state.projectData;
    if (!d.changeIdeas) d.changeIdeas = [];
    // Add to first active idea or create a default one
    let targetIdea = d.changeIdeas.find(ci => ci.status === 'active' || ci.status === 'planning');
    if (!targetIdea) {
        targetIdea = { id: 'ci-' + Date.now(), title, description: '', driverLink: '', status: 'active', pdsaCycles: [] };
        d.changeIdeas.push(targetIdea);
    }
    targetIdea.pdsaCycles.push({ title, startDate: '', start: '', owner: '', status: 'planning', plan: '', desc: '', prediction: '', do: '', study: '', act: '', actDecision: '' });
    syncPDSAFlat();
    if (window.saveData) window.saveData();
    renderPDSA();
    showToast('PDSA cycle added', 'success');
}

export function updatePDSA(index, field, value) {
    // Flat-index update — find the cycle in changeIdeas
    const d = state.projectData;
    let flat = 0;
    for (const idea of (d.changeIdeas || [])) {
        for (let j = 0; j < (idea.pdsaCycles || []).length; j++) {
            if (flat === index) {
                idea.pdsaCycles[j][field] = value;
                if (field === 'plan') idea.pdsaCycles[j].desc = value;
                if (field === 'startDate') idea.pdsaCycles[j].start = value;
                syncPDSAFlat();
                if (window.saveData) window.saveData();
                return;
            }
            flat++;
        }
    }
    // Fallback to direct pdsa array (legacy)
    if (d.pdsa?.[index]) { d.pdsa[index][field] = value; if (window.saveData) window.saveData(); }
}

export function deletePDSA(index) {
    window.showConfirmDialog('Delete this PDSA cycle?', () => {
        const d = state.projectData;
        let flat = 0;
        for (let i = 0; i < (d.changeIdeas || []).length; i++) {
            const cycles = d.changeIdeas[i].pdsaCycles || [];
            for (let j = 0; j < cycles.length; j++) {
                if (flat === index) {
                    cycles.splice(j, 1);
                    syncPDSAFlat();
                    if (window.saveData) window.saveData();
                    renderPDSA();
                    return;
                }
                flat++;
            }
        }
    }, 'Delete Cycle', 'Delete PDSA Cycle');
}


// ==========================================
// 7. STAKEHOLDER VIEW
// ==========================================

// Cards are compact (max-w-[112px], 2-3 short lines) inside a max-w-3xl
// (768px) square matrix — see the card markup below. MIN_DIST is the
// minimum center-to-center percent distance two cards need to avoid
// visibly touching; MARGIN keeps a card's center far enough from the
// matrix edge that its translate(-50%,-50%) box never gets clipped by the
// container boundary.
const STAKEHOLDER_MIN_DIST = 18; // percent units
const STAKEHOLDER_MARGIN = 9;    // percent units

function clampToMatrix(v) {
    return Math.max(STAKEHOLDER_MARGIN, Math.min(100 - STAKEHOLDER_MARGIN, v));
}

/**
 * Push (x, y) away from every position in `fixed` until it clears
 * STAKEHOLDER_MIN_DIST from all of them. Positions in `fixed` are never
 * themselves moved — only the point being resolved. This is what makes
 * dragging one stakeholder leave every other stakeholder exactly where it
 * was, instead of the old mutual-repulsion pass reshuffling the whole board.
 */
function nudgeAwayFromFixed(x, y, fixed, minDist = STAKEHOLDER_MIN_DIST) {
    let px = clampToMatrix(x), py = clampToMatrix(y);
    for (let iter = 0; iter < 50; iter++) {
        let moved = false;
        for (const fp of fixed) {
            const dx = px - fp.x, dy = py - fp.y;
            let dist = Math.sqrt(dx * dx + dy * dy);
            let nx, ny;
            if (dist < 0.0001) {
                // Landed exactly on another card (e.g. dropped right on top
                // of it) — dx/dy give no direction to push in, so pick one
                // instead of silently leaving the two stacked at dist 0.
                const angle = Math.random() * Math.PI * 2;
                nx = Math.cos(angle); ny = Math.sin(angle);
                dist = 0;
            } else {
                nx = dx / dist; ny = dy / dist;
            }
            if (dist < minDist) {
                const push = minDist - dist;
                px = clampToMatrix(px + nx * push);
                py = clampToMatrix(py + ny * push);
                moved = true;
            }
        }
        if (!moved) break;
    }
    return { x: px, y: py };
}

export function renderStakeholders() {
    const d = state.projectData;
    if (!d) return;
    
    const canvas = document.getElementById('stakeholder-canvas');
    if (!canvas) return;

    // On a phone the matrix cards overlap, so start with the list unless
    // the person has asked for the matrix.
    if (window.innerWidth < 640 && !window._stakeMatrixChosen) { toggleStakeView(); return; }
    
    const stakes = d.stakeholders || [];

    // Cards are spread apart for display only, and never out of their own
    // quadrant: the saved x/y (and so the quadrant) is exactly where the
    // trainee put it, and is what every other view reads too.
    // Card size as a % of the matrix (cards are ~112×44px; the matrix is up to
    // 768px wide, narrower on small screens).
    const matrixPx = Math.max(280, Math.min(768, (canvas.clientWidth || 768) - 48));
    const resolvedPositions = layoutStakeholders(stakes, { w: Math.min(34, (window.innerWidth < 769 ? 90 : 114) / matrixPx * 100), h: Math.min(12, 46 / matrixPx * 100), pad: 0.8, band: Math.min(12, 50 / matrixPx * 100) });

    canvas.innerHTML = `
        <div class="bg-white rounded-xl shadow-sm border border-slate-200 p-6 h-full">
            <header class="flex justify-between items-center mb-6">
                <div>
                    <h2 class="text-xl font-bold text-slate-800 flex items-center gap-2">
                        <i data-lucide="target" class="text-indigo-500"></i> Stakeholder Matrix
                    </h2>
                    <p class="text-slate-500 text-sm">Map stakeholder power vs interest. Drag a card to move it, or edit it to choose high or low.</p>
                </div>
                <div class="flex gap-2">
                    <button onclick="window._stakeMatrixChosen = false; window.toggleStakeView()" class="bg-slate-100 text-slate-700 px-3 py-1.5 rounded text-sm flex items-center gap-1">
                        <i data-lucide="list" class="w-4 h-4"></i> List View
                    </button>
                    <button onclick="window.addStarterStakeholders()" class="bg-indigo-50 text-indigo-700 border border-indigo-200 px-3 py-1.5 rounded text-sm flex items-center gap-1" title="Add the usual ED stakeholders, then drag them into position">
                        <i data-lucide="wand-2" class="w-4 h-4"></i> Usual ED stakeholders
                    </button>
                    <button onclick="window.addStakeholder()" class="bg-rcem-purple text-white px-3 py-1.5 rounded text-sm flex items-center gap-1">
                        <i data-lucide="plus" class="w-4 h-4"></i> Add
                    </button>
                </div>
            </header>
            
            <div id="stakeholder-matrix" class="relative w-full aspect-square max-w-3xl mx-auto border-2 border-slate-200 rounded-lg bg-gradient-to-br from-slate-50 to-slate-100">
                <div class="absolute inset-0 grid grid-cols-2 grid-rows-2 pointer-events-none z-0">
                    <div class="border-r border-b border-slate-200 p-3">
                        <span class="text-xs text-slate-500 font-semibold">Keep Satisfied</span>
                        <span class="block text-[10px] text-slate-400">High Power / Low Interest</span>
                    </div>
                    <div class="border-b border-slate-200 p-3 text-right">
                        <span class="text-xs text-slate-500 font-semibold">Manage Closely</span>
                        <span class="block text-[10px] text-slate-400">High Power / High Interest</span>
                    </div>
                    <div class="border-r border-slate-200 p-3 flex flex-col justify-end">
                        <span class="text-xs text-slate-500 font-semibold">Monitor</span>
                        <span class="block text-[10px] text-slate-400">Low Power / Low Interest</span>
                    </div>
                    <div class="p-3 text-right flex flex-col justify-end items-end">
                        <span class="text-xs text-slate-500 font-semibold">Keep Informed</span>
                        <span class="block text-[10px] text-slate-400">Low Power / High Interest</span>
                    </div>
                </div>

                <div class="absolute -left-10 top-1/2 -translate-y-1/2 -rotate-90 text-xs font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">Power ↑</div>
                <div class="absolute bottom-[-28px] left-1/2 -translate-x-1/2 text-xs font-bold text-slate-500 uppercase tracking-wider">Interest →</div>
                
                ${stakes.map((s, i) => {
                    const rp = resolvedPositions[i];
                    const bgColor = stakeholderQuadrant(s).card;
                    
                    return `
                    <div class="stakeholder-label absolute cursor-move group z-10" 
                         style="left: ${rp.x.toFixed(1)}%; top: ${(100 - rp.y).toFixed(1)}%; transform: translate(-50%, -50%);"
                         data-index="${i}"
                         id="stake-${i}">
                        <div class="${bgColor} text-white px-2 py-1.5 rounded-lg shadow-md hover:shadow-lg hover:z-30 transition-all text-[11px] font-medium max-w-[112px] text-center leading-tight">
                            <div class="font-bold truncate">${escapeHtml(s.name || 'Unknown')}</div>
                            ${s.role ? `<div class="text-[10px] mt-0.5 truncate">${escapeHtml(s.role)}</div>` : ''}
                            ${s.organisation ? `<div class="text-[10px] mt-0.5 truncate">${escapeHtml(s.organisation)}</div>` : ''}
                        </div>
                        <button onclick="event.stopPropagation(); window.editStakeholder(${i})"
                                class="absolute -top-2 -left-2 w-5 h-5 bg-indigo-500 text-white rounded-full opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center hover:bg-indigo-600" title="Edit" aria-label="Edit ${escapeHtml(s.name || 'stakeholder')}">
                            <i data-lucide="pencil" class="w-2.5 h-2.5 pointer-events-none"></i>
                        </button>
                        <button onclick="event.stopPropagation(); window.removeStake(${i})" 
                                class="absolute -top-2 -right-2 w-5 h-5 bg-red-500 text-white rounded-full opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-xs hover:bg-red-600" title="Remove" aria-label="Remove ${escapeHtml(s.name || 'stakeholder')}">
                            ×
                        </button>
                    </div>
                `;
                }).join('')}
            </div>
            
            <div class="mt-6 flex flex-wrap justify-center gap-4 text-xs">
                <div class="flex items-center gap-1"><span class="w-3 h-3 rounded bg-red-600"></span> Manage Closely</div>
                <div class="flex items-center gap-1"><span class="w-3 h-3 rounded bg-amber-700"></span> Keep Satisfied</div>
                <div class="flex items-center gap-1"><span class="w-3 h-3 rounded bg-blue-600"></span> Keep Informed</div>
                <div class="flex items-center gap-1"><span class="w-3 h-3 rounded bg-slate-500"></span> Monitor</div>
            </div>
        </div>
    `;
    
    initStakeholderDrag();
    
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

function initStakeholderDrag() {
    const matrix = document.getElementById('stakeholder-matrix');
    if (!matrix) return;
    
    const labels = matrix.querySelectorAll('.stakeholder-label');
    
    labels.forEach(label => {
        const index = parseInt(label.dataset.index);
        
        // Pointer events cover mouse, finger and pen. A finger tap that never
        // moves opens the edit box.
        label.addEventListener('pointerdown', (e) => {
            if (e.target.closest('button') || e.button > 0 || state.isReadOnly) return;
            e.preventDefault();
            
            const rect = matrix.getBoundingClientRect();
            const from = { x: e.clientX, y: e.clientY };
            let moved = false;
            
            const onMove = (ev) => {
                if (ev.pointerId !== e.pointerId) return;
                if (!moved && Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < 6) return;
                moved = true;
                const x = clampToMatrix(((ev.clientX - rect.left) / rect.width) * 100);
                const y = clampToMatrix(100 - ((ev.clientY - rect.top) / rect.height) * 100);
                
                label.style.left = `${x}%`;
                label.style.top = `${100 - y}%`;
            };
            
            const stop = () => {
                document.removeEventListener('pointermove', onMove);
                document.removeEventListener('pointerup', onUp);
                document.removeEventListener('pointercancel', onCancel);
            };
            const onCancel = (ev) => { if (ev.pointerId === e.pointerId) { stop(); renderStakeholders(); } };
            const onUp = (ev) => {
                if (ev.pointerId !== e.pointerId) return;
                stop();
                if (!moved) {
                    if (e.pointerType === 'mouse') return;
                    // The browser may or may not send a click after this tap (it
                    // does not for the first tap after a drag). If it does, it must
                    // not land on the new box's backdrop, which would shut it.
                    const swallow = (c) => { c.stopPropagation(); c.preventDefault(); };
                    document.addEventListener('click', swallow, { capture: true, once: true });
                    setTimeout(() => document.removeEventListener('click', swallow, true), 350);
                    editStakeholder(index);
                    return;
                }
                
                const rawX = clampToMatrix(((ev.clientX - rect.left) / rect.width) * 100);
                const rawY = clampToMatrix(100 - ((ev.clientY - rect.top) / rect.height) * 100);
                
                if (state.projectData.stakeholders && state.projectData.stakeholders[index]) {
                    // Only nudge THIS card away from every other stakeholder's
                    // existing position — those positions are treated as fixed
                    // and are never themselves moved, so dropping one card near
                    // another no longer reshuffles the rest of the board.
                    // Save exactly where it was dropped; the display layout
                    // keeps cards apart without moving anyone's quadrant.
                    state.projectData.stakeholders[index].x = Math.round(rawX * 10) / 10;
                    state.projectData.stakeholders[index].y = Math.round(rawY * 10) / 10;
                    if (window.saveData) window.saveData();
                    renderStakeholders();
                }
            };
            
            document.addEventListener('pointermove', onMove);
            document.addEventListener('pointerup', onUp);
            document.addEventListener('pointercancel', onCancel);
        });
    });
}

// Power and interest as two plain choices, for anyone who cannot or would
// rather not drag. Choosing the half a card is already in leaves it exactly
// where it was dragged to.
const HIGH_LOW = [{ value: 'high', label: 'High' }, { value: 'low', label: 'Low' }];
const highLow = (v) => ((v ?? 50) >= 50 ? 'high' : 'low');
const placeAt = (choice, current) => (current !== undefined && highLow(current) === choice ? current : choice === 'high' ? 75 : 25);

export function addStakeholder() {
    window.showInputModal(
        'Add Stakeholder',
        [
            { id: 'name', label: 'Name', type: 'text', placeholder: 'e.g. Dr Sarah Hart', required: true },
            { id: 'role', label: 'Role / Title', type: 'text', placeholder: 'e.g. Senior Nurse Manager' },
            { id: 'organisation', label: 'Organisation / Department', type: 'text', placeholder: 'e.g. Emergency Department' },
            { id: 'power', label: 'Power over this project', type: 'select', options: HIGH_LOW, value: 'high' },
            { id: 'interest', label: 'Interest in this project', type: 'select', options: HIGH_LOW, value: 'high' }
        ],
        (data) => {
            if (!state.projectData.stakeholders) state.projectData.stakeholders = [];
            // The middle of the chosen quarter; the map keeps cards apart.
            const x = placeAt(data.interest), y = placeAt(data.power);
            state.projectData.stakeholders.push({
                name: data.name,
                role: data.role || '',
                organisation: data.organisation || '',
                x, y
            });
            if (window.saveData) window.saveData();
            renderStakeholders();
            showToast('Stakeholder added', 'success');
        },
        'Add Stakeholder'
    );
}

export function updateStake(index, type, event) {
    // Handled by drag functionality
}

export function removeStake(index) {
    window.showConfirmDialog('Remove this stakeholder from the matrix?', () => {
        state.projectData.stakeholders.splice(index, 1);
        if (window.saveData) window.saveData();
        renderStakeholders();
        showToast('Stakeholder removed', 'info');
    }, 'Remove', 'Remove Stakeholder');
}

export function editStakeholder(index) {
    if (!state.projectData.stakeholders) return;
    const s = state.projectData.stakeholders[index];
    if (!s) return;
    window.showInputModal(
        'Edit Stakeholder',
        [
            { id: 'name', label: 'Name', type: 'text', placeholder: 'e.g. Dr Sarah Hart', required: true, value: s.name || '' },
            { id: 'role', label: 'Role / Title', type: 'text', placeholder: 'e.g. Senior Nurse Manager', value: s.role || '' },
            { id: 'organisation', label: 'Organisation / Department', type: 'text', placeholder: 'e.g. Emergency Department', value: s.organisation || '' },
            { id: 'power', label: 'Power over this project', type: 'select', options: HIGH_LOW, value: highLow(s.y) },
            { id: 'interest', label: 'Interest in this project', type: 'select', options: HIGH_LOW, value: highLow(s.x) }
        ],
        (data) => {
            state.projectData.stakeholders[index].name = data.name;
            state.projectData.stakeholders[index].role = data.role || '';
            state.projectData.stakeholders[index].organisation = data.organisation || '';
            state.projectData.stakeholders[index].x = placeAt(data.interest, s.x);
            state.projectData.stakeholders[index].y = placeAt(data.power, s.y);
            if (window.saveData) window.saveData();
            renderStakeholders();
            showToast('Stakeholder updated', 'success');
        },
        'Save Changes'
    );
}

export function toggleStakeView() {
    const d = state.projectData;
    const stakes = d.stakeholders || [];
    
    const canvas = document.getElementById('stakeholder-canvas');
    if (!canvas) return;
    
    canvas.innerHTML = `
        <div class="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
            <header class="flex justify-between items-center mb-6">
                <div>
                    <h2 class="text-xl font-bold text-slate-800 flex items-center gap-2">
                        <i data-lucide="list" class="text-indigo-500"></i> Stakeholder List
                    </h2>
                </div>
                <div class="flex gap-2">
                    <button onclick="window.addStarterStakeholders()" class="bg-indigo-50 text-indigo-700 border border-indigo-200 px-3 py-1.5 rounded text-sm flex items-center gap-1" title="Add the usual ED stakeholders, then drag them into position">
                        <i data-lucide="wand-2" class="w-4 h-4"></i> Usual ED stakeholders
                    </button>
                    <button onclick="window._stakeMatrixChosen = true; window.renderStakeholders()" class="bg-slate-100 text-slate-700 px-3 py-1.5 rounded text-sm flex items-center gap-1">
                        <i data-lucide="grid-3x3" class="w-4 h-4"></i> Matrix View
                    </button>
                    <button onclick="window.addStakeholder()" class="bg-rcem-purple text-white px-3 py-1.5 rounded text-sm flex items-center gap-1">
                        <i data-lucide="plus" class="w-4 h-4"></i> Add
                    </button>
                </div>
            </header>
            
            ${stakes.length === 0 ? `
                <p class="text-slate-500 text-center py-8">No stakeholders added yet.</p>
            ` : `
                <div class="overflow-x-auto">
                    <table class="w-full stack-on-phone">
                        <thead class="bg-slate-50">
                            <tr class="text-xs text-slate-500 uppercase">
                                <th class="px-4 py-3 text-left">Name</th>
                                <th class="px-4 py-3 text-left">Role</th>
                                <th class="px-4 py-3 text-left">Power</th>
                                <th class="px-4 py-3 text-left">Interest</th>
                                <th class="px-4 py-3 text-left">Strategy</th>
                                <th class="px-4 py-3"><span class="sr-only">Actions</span></th>
                            </tr>
                        </thead>
                        <tbody class="divide-y divide-slate-100">
                            ${stakes.map((s, i) => {
                                const power = Math.round(s.y ?? 50);
                                const interest = Math.round(s.x ?? 50);
                                const q = stakeholderQuadrant(s);
                                const strategy = q.label;
                                const strategyColor = { manage: 'text-red-600', satisfy: 'text-amber-700', inform: 'text-blue-600', monitor: 'text-slate-600' }[q.key];
                                
                                return `
                                    <tr class="hover:bg-slate-50">
                                        <td class="px-4 py-3 font-medium">${escapeHtml(s.name)}</td>
                                        <td data-label="Role" class="px-4 py-3 text-sm text-slate-600">
                                            <div>${escapeHtml(s.role || '-')}</div>
                                            ${s.organisation ? `<div class="text-xs text-slate-400">${escapeHtml(s.organisation)}</div>` : ''}
                                        </td>
                                        <td data-label="Power" class="px-4 py-3 text-sm">${power}%</td>
                                        <td data-label="Interest" class="px-4 py-3 text-sm">${interest}%</td>
                                        <td data-label="Strategy" class="px-4 py-3 text-sm font-medium ${strategyColor}">${strategy}</td>
                                        <td class="px-4 py-3 text-right flex items-center justify-end gap-2">
                                            <button onclick="window.editStakeholder(${i})" class="text-slate-500 hover:text-indigo-500" title="Edit" aria-label="Edit stakeholder">
                                                <i data-lucide="pencil" class="w-4 h-4"></i>
                                            </button>
                                            <button onclick="window.removeStake(${i})" class="text-slate-500 hover:text-red-500" title="Remove" aria-label="Remove stakeholder">
                                                <i data-lucide="trash-2" class="w-4 h-4"></i>
                                            </button>
                                        </td>
                                    </tr>
                                `;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
            `}
        </div>
    `;
    
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

window.renderStakeholders = renderStakeholders;

// ==========================================
// 8. PROJECT CHARTER
// ==========================================

const CHARTER_PHASES = [
    'Start Out', 'Define & Scope', 'Measure & Understand',
    'Design & Plan', 'Pilot & Implement', 'Sustain & Share'
];

function ensureCharter(d) {
    if (!d.charter || typeof d.charter !== 'object') d.charter = {};
    const c = d.charter;
    const defaults = {
        preparedBy: '', date: '', execSponsor: '', aim: '', rationale: '', keyAreaOfFocus: '',
        startDate: '', endDate: '', objectives: '', scopeIn: '', scopeOut: '', benefits: [], costs: [],
        milestones: CHARTER_PHASES.map(phase => ({ phase, targetDate: '' })),
        team: [], additionalResources: '', lineManagerName: '', lineManagerSignatureDate: ''
    };
    Object.keys(defaults).forEach(key => {
        if (c[key] === undefined || c[key] === null) c[key] = defaults[key];
    });
    if (!Array.isArray(c.benefits)) c.benefits = [];
    if (!Array.isArray(c.costs)) c.costs = [];
    if (!Array.isArray(c.team)) c.team = [];
    if (!Array.isArray(c.milestones) || c.milestones.length !== CHARTER_PHASES.length) {
        c.milestones = defaults.milestones;
    } else {
        c.milestones = CHARTER_PHASES.map((phase, index) => ({
            phase,
            targetDate: c.milestones[index]?.targetDate || ''
        }));
    }
    // The aim is written once, on Define & Measure; the charter mirrors it.
    c.aim = d.checklist?.aim || '';
    if (!c.rationale && d.checklist?.problem_desc) c.rationale = d.checklist.problem_desc;
    return c;
}

// Read-only block for charter fields that live on another page
function charterLinked(label, bodyHtml, view, fieldId, pageName) {
    return `
        <div class="block">
            <span class="block text-xs font-bold uppercase tracking-wide text-slate-500 mb-1">${label}</span>
            <div class="w-full p-2.5 border border-slate-200 bg-slate-50 rounded-lg text-sm text-slate-700">${bodyHtml}</div>
            <button type="button" onclick="window.goToField('${view}', '${fieldId}')" class="mt-1 text-xs font-medium text-indigo-600 hover:underline">Edit on ${pageName} &rarr;</button>
        </div>
    `;
}

function charterMilestoneTasks(d) {
    const tasks = Array.isArray(d.gantt) ? d.gantt.filter(t => t && t.name) : [];
    const flagged = tasks.filter(t => t.milestone);
    return (flagged.length ? flagged : tasks).slice().sort((x, y) => String(x.start || '').localeCompare(String(y.start || '')));
}

function charterInput(label, field, value, type = 'text', placeholder = '') {
    return `
        <label class="block">
            <span class="block text-xs font-bold uppercase tracking-wide text-slate-500 mb-1">${label}</span>
            <input type="${type}" value="${escapeHtml(value || '')}" placeholder="${escapeHtml(placeholder)}"
                onchange="window.updateCharterField('${field}', this.value)"
                class="w-full p-2.5 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-rcem-purple focus:border-rcem-purple">
        </label>
    `;
}

function charterTextarea(label, field, value, placeholder = '', extraClass = '') {
    return `
        <label class="block ${extraClass}">
            <span class="block text-xs font-bold uppercase tracking-wide text-slate-500 mb-1">${label}</span>
            <textarea onchange="window.updateCharterField('${field}', this.value)" placeholder="${escapeHtml(placeholder)}"
                class="w-full p-2.5 border border-slate-300 rounded-lg text-sm min-h-[100px] focus:ring-2 focus:ring-rcem-purple focus:border-rcem-purple">${escapeHtml(value || '')}</textarea>
        </label>
    `;
}

export function renderCharter() {
    const d = state.projectData;
    const container = document.getElementById('charter-container');
    if (!d || !container) return;
    const c = ensureCharter(d);
    const team = Array.isArray(d.teamMembers) ? d.teamMembers : [];
    const milestoneTasks = charterMilestoneTasks(d);

    container.innerHTML = `
        <header class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
            <div>
                <h1 class="text-2xl font-bold text-slate-800 flex items-center gap-2">
                    <i data-lucide="file-signature" class="text-rcem-purple"></i> Project Charter
                </h1>
                <p class="text-slate-500 text-sm mt-1">Define the purpose, scope, benefits, resources and governance for your QIP.</p>
            </div>
            <button onclick="window.printCharter()" class="bg-rcem-purple text-white px-4 py-2 rounded-lg flex items-center gap-2 hover:bg-indigo-700 transition-colors">
                <i data-lucide="printer" class="w-4 h-4"></i> Print / Export Charter
            </button>
        </header>

        <div class="space-y-6">
            <section class="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
                <h3 class="font-bold text-slate-800 mb-4 flex items-center gap-2"><i data-lucide="clipboard-pen-line" class="w-4 h-4 text-indigo-500"></i> Project Details</h3>
                <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                    ${charterInput('Prepared by', 'preparedBy', c.preparedBy, 'text', 'Name')}
                    ${charterInput('Date', 'date', c.date, 'date')}
                    ${charterInput('Executive sponsor', 'execSponsor', c.execSponsor, 'text', 'Name / role')}
                </div>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                    ${charterLinked('Aim', c.aim ? `<span class="whitespace-pre-wrap">${escapeHtml(c.aim)}</span>` : '<span class="italic text-slate-400">No SMART aim written yet.</span>', 'checklist', 'check-aim', 'Define &amp; Measure')}
                    ${charterTextarea('Rationale', 'rationale', c.rationale, 'Why is this work needed?')}
                </div>
                <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
                    ${charterInput('Key area of focus', 'keyAreaOfFocus', c.keyAreaOfFocus, 'text', 'e.g. patient safety')}
                    ${charterInput('Start date', 'startDate', c.startDate, 'date')}
                    ${charterInput('End date', 'endDate', c.endDate, 'date')}
                </div>
                <div class="mt-4">${charterTextarea('Objectives', 'objectives', c.objectives, 'Enter SMART objectives, one per line')}</div>
            </section>

            <section class="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
                <h3 class="font-bold text-slate-800 mb-4 flex items-center gap-2"><i data-lucide="scan-line" class="w-4 h-4 text-cyan-500"></i> Project Scope</h3>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                    ${charterTextarea('Project Scope – IN', 'scopeIn', c.scopeIn, 'Included services, patients, processes and locations')}
                    ${charterTextarea('Project Scope – OUT', 'scopeOut', c.scopeOut, 'Explicit exclusions and boundaries')}
                </div>
            </section>

            <section class="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
                <div class="flex justify-between items-center gap-4 mb-4">
                    <div><h3 class="font-bold text-slate-800 flex items-center gap-2"><i data-lucide="sparkles" class="w-4 h-4 text-emerald-500"></i> Benefits</h3><p class="text-xs text-slate-500 mt-1">What value will the project deliver and for whom?</p></div>
                    <button onclick="window.addCharterBenefit()" class="bg-emerald-500 text-white px-3 py-1.5 rounded text-sm flex items-center gap-1 hover:bg-emerald-600"><i data-lucide="plus" class="w-4 h-4"></i> Add benefit</button>
                </div>
                ${c.benefits.length ? `
                    <div class="overflow-x-auto border border-slate-200 rounded-lg" tabindex="0" role="region" aria-label="Table: scrolls sideways on a small screen"><table class="w-full text-sm"><thead class="bg-slate-50 text-xs text-slate-500 uppercase"><tr><th class="px-3 py-2 text-left">Benefit</th><th class="px-3 py-2 text-left">Measure</th><th class="px-3 py-2 text-left">Stakeholder</th><th class="px-2 py-2"><span class="sr-only">Actions</span></th></tr></thead><tbody class="divide-y divide-slate-100">${c.benefits.map((row, index) => `<tr><td class="p-1"><input value="${escapeHtml(row.benefit || '')}" onchange="window.updateCharterBenefit(${index}, 'benefit', this.value)" class="w-full p-2 border border-slate-200 rounded text-sm" placeholder="Expected benefit"></td><td class="p-1"><input value="${escapeHtml(row.measure || '')}" onchange="window.updateCharterBenefit(${index}, 'measure', this.value)" class="w-full p-2 border border-slate-200 rounded text-sm" placeholder="How it will be measured"></td><td class="p-1"><input value="${escapeHtml(row.stakeholder || '')}" onchange="window.updateCharterBenefit(${index}, 'stakeholder', this.value)" class="w-full p-2 border border-slate-200 rounded text-sm" placeholder="Who benefits"></td><td class="p-1 text-center"><button onclick="window.removeCharterBenefit(${index})" class="text-slate-300 hover:text-red-500 p-1" title="Remove benefit"><i data-lucide="trash-2" class="w-4 h-4"></i></button></td></tr>`).join('')}</tbody></table></div>
                ` : '<p class="text-sm text-slate-500 italic">No benefits added yet.</p>'}
            </section>

            <section class="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
                <div class="flex justify-between items-center gap-4 mb-4">
                    <div><h3 class="font-bold text-slate-800 flex items-center gap-2"><i data-lucide="wallet-cards" class="w-4 h-4 text-amber-500"></i> Costs</h3><p class="text-xs text-slate-500 mt-1">Record estimated costs and accountable stakeholders.</p></div>
                    <button onclick="window.addCharterCost()" class="bg-amber-500 text-white px-3 py-1.5 rounded text-sm flex items-center gap-1 hover:bg-amber-600"><i data-lucide="plus" class="w-4 h-4"></i> Add cost</button>
                </div>
                ${c.costs.length ? `
                    <div class="overflow-x-auto border border-slate-200 rounded-lg" tabindex="0" role="region" aria-label="Table: scrolls sideways on a small screen"><table class="w-full text-sm"><thead class="bg-slate-50 text-xs text-slate-500 uppercase"><tr><th class="px-3 py-2 text-left">Description</th><th class="px-3 py-2 text-left">Estimated cost</th><th class="px-3 py-2 text-left">Stakeholder</th><th class="px-2 py-2"><span class="sr-only">Actions</span></th></tr></thead><tbody class="divide-y divide-slate-100">${c.costs.map((row, index) => `<tr><td class="p-1"><input value="${escapeHtml(row.description || '')}" onchange="window.updateCharterCost(${index}, 'description', this.value)" class="w-full p-2 border border-slate-200 rounded text-sm" placeholder="Item / resource"></td><td class="p-1"><input value="${escapeHtml(row.estimatedCost || '')}" onchange="window.updateCharterCost(${index}, 'estimatedCost', this.value)" class="w-full p-2 border border-slate-200 rounded text-sm" placeholder="e.g. £250"></td><td class="p-1"><input value="${escapeHtml(row.stakeholder || '')}" onchange="window.updateCharterCost(${index}, 'stakeholder', this.value)" class="w-full p-2 border border-slate-200 rounded text-sm" placeholder="Budget holder"></td><td class="p-1 text-center"><button onclick="window.removeCharterCost(${index})" class="text-slate-300 hover:text-red-500 p-1" title="Remove cost"><i data-lucide="trash-2" class="w-4 h-4"></i></button></td></tr>`).join('')}</tbody></table></div>
                ` : '<p class="text-sm text-slate-500 italic">No costs added yet.</p>'}
            </section>

            <section class="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
                <div class="flex justify-between items-center gap-4 mb-4">
                    <div><h3 class="font-bold text-slate-800 flex items-center gap-2"><i data-lucide="milestone" class="w-4 h-4 text-violet-500"></i> Milestones</h3><p class="text-xs text-slate-500 mt-1">Taken from your Timeline${milestoneTasks.some(t => t.milestone) ? ' (tasks marked as milestones)' : ''}.</p></div>
                    <button type="button" onclick="window.router('gantt')" class="text-xs font-medium text-indigo-600 hover:underline whitespace-nowrap">Edit on Timeline &rarr;</button>
                </div>
                ${milestoneTasks.length ? `<div class="overflow-x-auto border border-slate-200 rounded-lg" tabindex="0" role="region" aria-label="Table: scrolls sideways on a small screen"><table class="w-full text-sm"><thead class="bg-slate-50 text-xs text-slate-500 uppercase"><tr><th class="px-3 py-2 text-left">Milestone</th><th class="px-3 py-2 text-left">Date</th><th class="px-3 py-2 text-left">Owner</th></tr></thead><tbody class="divide-y divide-slate-100">${milestoneTasks.map(t => `<tr><td class="px-3 py-2">${escapeHtml(t.name)}</td><td class="px-3 py-2 whitespace-nowrap">${escapeHtml(formatDate(t.end || t.start))}</td><td class="px-3 py-2">${escapeHtml(t.owner || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="text-sm text-slate-500 italic">No tasks on the Timeline yet.</p>'}
            </section>

            <section class="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
                <div class="flex justify-between items-center gap-4 mb-4">
                    <div><h3 class="font-bold text-slate-800 flex items-center gap-2"><i data-lucide="users-round" class="w-4 h-4 text-pink-500"></i> Project Team</h3><p class="text-xs text-slate-500 mt-1">Your QI Team, as recorded on Team &amp; Leadership.</p></div>
                    <button type="button" onclick="window.router('team')" class="text-xs font-medium text-indigo-600 hover:underline whitespace-nowrap">Edit on Team &amp; Leadership &rarr;</button>
                </div>
                ${team.length ? `<div class="overflow-x-auto border border-slate-200 rounded-lg" tabindex="0" role="region" aria-label="Table: scrolls sideways on a small screen"><table class="w-full text-sm"><thead class="bg-slate-50 text-xs text-slate-500 uppercase"><tr><th class="px-3 py-2 text-left">Name</th><th class="px-3 py-2 text-left">Role</th><th class="px-3 py-2 text-left">Grade</th><th class="px-3 py-2 text-left">Contribution</th></tr></thead><tbody class="divide-y divide-slate-100">${team.map(m => `<tr><td class="px-3 py-2">${escapeHtml(m.name || '')}</td><td class="px-3 py-2">${escapeHtml(m.role || '')}</td><td class="px-3 py-2">${escapeHtml(m.grade || '')}</td><td class="px-3 py-2">${escapeHtml(m.responsibilities || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="text-sm text-slate-500 italic">No team members added yet.</p>'}
            </section>

            <section class="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
                <h3 class="font-bold text-slate-800 mb-4 flex items-center gap-2"><i data-lucide="badge-check" class="w-4 h-4 text-emerald-500"></i> Resources and Approval</h3>
                ${charterTextarea('Additional resources', 'additionalResources', c.additionalResources, 'Equipment, facilities, training, data support or other resources required')}
                <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                    ${charterInput('Line manager name', 'lineManagerName', c.lineManagerName, 'text', 'Name')}
                    ${charterInput('Line manager signature date', 'lineManagerSignatureDate', c.lineManagerSignatureDate, 'date')}
                </div>
            </section>
        </div>
    `;
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

function saveCharter() { if (window.saveData) window.saveData(); }

export function updateCharterField(field, value) {
    const c = ensureCharter(state.projectData);
    c[field] = value;
    saveCharter();
}
export function addCharterBenefit() { const c = ensureCharter(state.projectData); c.benefits.push({ benefit: '', measure: '', stakeholder: '' }); saveCharter(); renderCharter(); }
export function updateCharterBenefit(index, field, value) { const row = ensureCharter(state.projectData).benefits[index]; if (row) { row[field] = value; saveCharter(); } }
export function removeCharterBenefit(index) {
    const remove = () => { ensureCharter(state.projectData).benefits.splice(index, 1); saveCharter(); renderCharter(); };
    const row = ensureCharter(state.projectData).benefits[index] || {};
    if (!(row.benefit || row.measure || row.stakeholder)) { remove(); return; }   // an empty row needs no question
    window.showConfirmDialog(`Remove this benefit?\n\n${row.benefit || row.measure || row.stakeholder}`, remove, 'Remove', 'Remove benefit');
}
export function addCharterCost() { const c = ensureCharter(state.projectData); c.costs.push({ description: '', estimatedCost: '', stakeholder: '' }); saveCharter(); renderCharter(); }
export function updateCharterCost(index, field, value) { const row = ensureCharter(state.projectData).costs[index]; if (row) { row[field] = value; saveCharter(); } }
export function removeCharterCost(index) { ensureCharter(state.projectData).costs.splice(index, 1); saveCharter(); renderCharter(); }

export function printCharter() {
    const d = state.projectData;
    if (!d) return;
    const c = ensureCharter(d);
    const section = (title, content) => `<section><h2>${title}</h2><div class="box">${content || 'Not specified.'}</div></section>`;
    const text = value => escapeHtml(value || '').replace(/\n/g, '<br>');
    const rows = (items, fields) => items.length ? `<table><thead><tr>${fields.map(field => `<th>${field.label}</th>`).join('')}</tr></thead><tbody>${items.map(item => `<tr>${fields.map(field => `<td>${text(item[field.key])}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p>Not specified.</p>';
    const popup = window.open('', '_blank');
    if (!popup) { showToast('Please allow pop-ups to export the project charter', 'error'); return; }
    popup.document.write(`<!DOCTYPE html><html><head><title>Project Charter</title><style>body{font-family:Arial,sans-serif;color:#1e293b;line-height:1.45;padding:32px;max-width:1000px;margin:auto}.header{border-bottom:3px solid #2d2e83;padding-bottom:16px;margin-bottom:24px}h1{color:#2d2e83;margin:0 0 6px;font-size:26px}h2{color:#2d2e83;font-size:16px;margin:22px 0 8px}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.meta{background:#f8fafc;border:1px solid #cbd5e1;padding:10px;border-radius:4px}.label{font-size:10px;text-transform:uppercase;color:#64748b;font-weight:bold}.box{background:#f8fafc;border:1px solid #cbd5e1;padding:12px;border-radius:4px;min-height:28px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #cbd5e1;padding:8px;text-align:left;vertical-align:top}th{background:#eef2ff;color:#312e81}.print{display:block;margin:20px auto;padding:10px 18px;background:#2d2e83;color:white;border:0;border-radius:4px;cursor:pointer}@media print{body{padding:0}.print{display:none}.grid{grid-template-columns:repeat(3,1fr)}section{break-inside:avoid}}</style></head><body><div class="header"><h1>Project Charter</h1><p><strong>${text(d.meta?.title || 'Untitled QIP')}</strong></p></div><div class="grid"><div class="meta"><div class="label">Prepared by</div>${text(c.preparedBy)}</div><div class="meta"><div class="label">Date</div>${text(c.date)}</div><div class="meta"><div class="label">Executive sponsor</div>${text(c.execSponsor)}</div></div>${section('Aim', text(c.aim))}${section('Rationale', text(c.rationale))}<div class="grid"><div class="meta"><div class="label">Key area of focus</div>${text(c.keyAreaOfFocus)}</div><div class="meta"><div class="label">Start date</div>${text(c.startDate)}</div><div class="meta"><div class="label">End date</div>${text(c.endDate)}</div></div>${section('Objectives', text(c.objectives))}<div class="grid">${section('Project Scope – IN', text(c.scopeIn))}${section('Project Scope – OUT', text(c.scopeOut))}</div>${section('Benefits', rows(c.benefits, [{ key: 'benefit', label: 'Benefit' }, { key: 'measure', label: 'Measure' }, { key: 'stakeholder', label: 'Stakeholder' }]))}${section('Costs', rows(c.costs, [{ key: 'description', label: 'Description' }, { key: 'estimatedCost', label: 'Estimated cost' }, { key: 'stakeholder', label: 'Stakeholder' }]))}${section('Milestones', rows(charterMilestoneTasks(d).map(t => ({ name: t.name, date: formatDate(t.end || t.start), owner: t.owner || '' })), [{ key: 'name', label: 'Milestone' }, { key: 'date', label: 'Date' }, { key: 'owner', label: 'Owner' }]))}${section('Team', rows(Array.isArray(d.teamMembers) ? d.teamMembers : [], [{ key: 'name', label: 'Name' }, { key: 'role', label: 'Role' }, { key: 'grade', label: 'Grade' }, { key: 'responsibilities', label: 'Contribution' }]))}${section('Additional resources', text(c.additionalResources))}<div class="grid"><div class="meta"><div class="label">Line manager name</div>${text(c.lineManagerName)}</div><div class="meta"><div class="label">Signature date</div>${text(c.lineManagerSignatureDate)}</div></div><button class="print" onclick="window.print()">Print to PDF</button><script>window.onload=function(){setTimeout(function(){window.print()},500)}</script></body></html>`);
    popup.document.close();
}

// ==========================================
// 9. ACTION PLAN
// ==========================================

export function renderActionPlan() {
    const d = state.projectData;
    const container = document.getElementById('action-plan-container');
    if (!d || !container) return;
    if (!Array.isArray(d.actionPlan)) d.actionPlan = [];
    const changeIdeas = Array.isArray(d.changeIdeas) ? d.changeIdeas : [];
    const statusOptions = [
        ['not-started', 'Not started'], ['in-progress', 'In progress'], ['done', 'Done']
    ];

    container.innerHTML = `
        <header class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
            <div><h1 class="text-2xl font-bold text-slate-800 flex items-center gap-2"><i data-lucide="list-todo" class="text-cyan-500"></i> Action Plan</h1><p class="text-slate-500 text-sm mt-1">Turn objectives and change ideas into visible, owned actions.</p></div>
            <div class="flex gap-2 flex-wrap">
                <button onclick="window.addActionsFromChangeIdeas()" class="bg-indigo-50 text-indigo-700 border border-indigo-200 px-3 py-2 rounded-lg flex items-center gap-2 hover:bg-indigo-100 transition-colors text-sm" title="One action per change idea that does not have one yet"><i data-lucide="wand-2" class="w-4 h-4"></i> From change ideas</button>
                <button onclick="window.addActionPlanRow()" class="bg-rcem-purple text-white px-4 py-2 rounded-lg flex items-center gap-2 hover:bg-indigo-700 transition-colors"><i data-lucide="plus" class="w-4 h-4"></i> Add action</button>
            </div>
        </header>
        <div class="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
            ${d.actionPlan.length ? `<div class="overflow-x-auto"><table class="w-full min-w-[980px] text-sm stack-on-phone"><thead class="bg-slate-50"><tr class="text-xs text-slate-500 uppercase"><th class="px-3 py-3 text-left w-[17%]">Objective</th><th class="px-3 py-3 text-left w-[23%]">Action</th><th class="px-3 py-3 text-left w-[13%]">By Whom</th><th class="px-3 py-3 text-left w-[12%]">By When</th><th class="px-3 py-3 text-left w-[18%]">Possible Issues</th><th class="px-3 py-3 text-left w-[14%]">Status</th><th class="px-2 py-3"><span class="sr-only">Actions</span></th></tr></thead><tbody class="divide-y divide-slate-100">${d.actionPlan.map((row, index) => `<tr class="align-top hover:bg-slate-50"><td data-label="Objective" class="p-1.5"><textarea aria-label="Objective" onchange="window.updateActionPlanRow(${jsArg(row.id)}, 'objective', this.value)" class="w-full p-2 border border-slate-200 rounded text-sm min-h-[72px]" placeholder="Objective">${escapeHtml(row.objective || '')}</textarea></td><td data-label="Action" class="p-1.5"><textarea aria-label="Action" onchange="window.updateActionPlanRow(${jsArg(row.id)}, 'action', this.value)" class="w-full p-2 border border-slate-200 rounded text-sm min-h-[50px]" placeholder="Action">${escapeHtml(row.action || '')}</textarea>${changeIdeas.length ? `<select aria-label="Linked change idea" onchange="window.updateActionPlanRow(${jsArg(row.id)}, 'changeIdeaId', this.value || null)" class="w-full mt-1.5 p-1.5 border border-slate-200 rounded text-xs text-slate-600"><option value="">Link a change idea (optional)</option>${changeIdeas.map(idea => `<option value="${escapeHtml(idea.id || '')}" ${row.changeIdeaId === idea.id ? 'selected' : ''}>${escapeHtml(idea.title || 'Untitled change idea')}</option>`).join('')}</select>` : ''}</td><td data-label="By whom" class="p-1.5"><input aria-label="By whom" value="${escapeHtml(row.byWhom || '')}" onchange="window.updateActionPlanRow(${jsArg(row.id)}, 'byWhom', this.value)" class="w-full p-2 border border-slate-200 rounded text-sm" placeholder="Owner"></td><td data-label="By when" class="p-1.5"><input type="date" aria-label="By when" value="${escapeHtml(row.byWhen || '')}" onchange="window.updateActionPlanRow(${jsArg(row.id)}, 'byWhen', this.value)" class="w-full p-2 border border-slate-200 rounded text-sm"></td><td data-label="Possible issues" class="p-1.5"><textarea aria-label="Possible issues" onchange="window.updateActionPlanRow(${jsArg(row.id)}, 'possibleIssues', this.value)" class="w-full p-2 border border-slate-200 rounded text-sm min-h-[72px]" placeholder="Risks, blockers, dependencies">${escapeHtml(row.possibleIssues || '')}</textarea></td><td data-label="Status" class="p-1.5"><select aria-label="Status" onchange="window.updateActionPlanRow(${jsArg(row.id)}, 'status', this.value)" class="w-full p-2 border border-slate-200 rounded text-sm">${statusOptions.map(([value, label]) => `<option value="${value}" ${row.status === value ? 'selected' : ''}>${label}</option>`).join('')}</select></td><td class="p-1.5 text-center"><button onclick="window.deleteActionPlanRow(${jsArg(row.id)})" class="text-slate-300 hover:text-red-500 p-2" title="Delete action"><i data-lucide="trash-2" class="w-4 h-4"></i></button></td></tr>`).join('')}</tbody></table></div>` : `<div class="p-12 text-center"><i data-lucide="list-checks" class="w-14 h-14 text-slate-300 mx-auto mb-3"></i><h3 class="font-bold text-slate-700 mb-1">No actions yet</h3><p class="text-sm text-slate-500 mb-4">Add an action to record what will be done, by whom and by when.</p><button onclick="window.addActionPlanRow()" class="bg-rcem-purple text-white px-4 py-2 rounded-lg text-sm font-medium">Add first action</button></div>`}
        </div>
    `;
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

export function addActionPlanRow() {
    const d = state.projectData;
    if (!Array.isArray(d.actionPlan)) d.actionPlan = [];
    d.actionPlan.push({ id: `action_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, objective: '', action: '', byWhom: '', byWhen: '', possibleIssues: '', status: 'not-started', changeIdeaId: null });
    if (window.saveData) window.saveData();
    renderActionPlan();
}
export function updateActionPlanRow(id, field, value) {
    const row = (state.projectData.actionPlan || []).find(action => action.id === id);
    if (row) { row[field] = value; if (window.saveData) window.saveData(); }
}
export function deleteActionPlanRow(id) {
    window.showConfirmDialog('Delete this action from the plan?', () => {
        state.projectData.actionPlan = (state.projectData.actionPlan || []).filter(action => action.id !== id);
        if (window.saveData) window.saveData();
        renderActionPlan();
        showToast('Action deleted', 'info');
    }, 'Delete', 'Delete Action');
}

window.renderCharter = renderCharter;
window.updateCharterField = updateCharterField;
window.addCharterBenefit = addCharterBenefit;
window.updateCharterBenefit = updateCharterBenefit;
window.removeCharterBenefit = removeCharterBenefit;
window.addCharterCost = addCharterCost;
window.updateCharterCost = updateCharterCost;
window.removeCharterCost = removeCharterCost;
window.printCharter = printCharter;
window.renderActionPlan = renderActionPlan;
window.addActionPlanRow = addActionPlanRow;
window.updateActionPlanRow = updateActionPlanRow;
window.deleteActionPlanRow = deleteActionPlanRow;


// ==========================================
// 10. GANTT VIEW
// ==========================================

let ganttZoomLevel = 'fit';

export function renderGantt() {
    const d = state.projectData;
    if (!d) return;
    
    const container = document.getElementById('gantt-container');
    if (!container) return;
    
    const tasks = d.gantt || [];
    
    if (tasks.length === 0) {
        container.innerHTML = `
            <div class="text-center py-12">
                <i data-lucide="calendar-clock" class="w-16 h-16 text-slate-300 mx-auto mb-4"></i>
                <p class="text-slate-500 mb-4">No tasks yet. Draft the whole timeline from your rotation end date, or add tasks one by one.</p>
                <div class="flex flex-wrap gap-2 justify-center">
                    <button onclick="window.draftTimeline()" class="bg-rcem-purple text-white px-4 py-2 rounded-lg flex items-center gap-2"><i data-lucide="wand-2" class="w-4 h-4"></i> Draft a timeline</button>
                    <button onclick="window.openGanttModal()" class="bg-slate-200 text-slate-800 px-4 py-2 rounded-lg">Add First Task</button>
                </div>
            </div>
        `;
        if (typeof lucide !== 'undefined') lucide.createIcons();
        return;
    }
    
    // yyyy-mm-dd read as a local date, so bars line up with the day headers.
    const localDate = (v) => {
        const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
        const dt = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(v);
        return isNaN(dt) ? null : dt;
    };
    let minDate = new Date(); minDate.setHours(0, 0, 0, 0);
    let maxDate = new Date(minDate);
    tasks.forEach(t => {
        const s = localDate(t.start);
        if (s && s < minDate) minDate = new Date(s);
        const e = localDate(t.end);
        if (e && e > maxDate) maxDate = new Date(e);
    });
    
    const padding = ganttZoomLevel === 'days' ? 7 : ganttZoomLevel === 'weeks' ? 14 : 30;
    minDate.setDate(minDate.getDate() - padding);
    maxDate.setDate(maxDate.getDate() + padding);
    
    const totalDays = Math.ceil((maxDate - minDate) / (1000 * 60 * 60 * 24));
    // "Fit" scales dayWidth so the WHOLE timeline is visible without scrolling
    // (previously the default view only showed the first couple of tasks and
    // you had to know to scroll right to find the rest). Falls back to the
    // same granularity as the explicit zoom levels for the header labels.
    const nameWidth = window.innerWidth < 640 ? 112 : 256;
    // The width really left for the bars (860 if the page is not on screen).
    const box = getComputedStyle(container);
    const inner = container.clientWidth - parseFloat(box.paddingLeft) - parseFloat(box.paddingRight) - 2;
    const fitTarget = container.clientWidth ? Math.max(120, inner - nameWidth) : 860;
    const fitDayWidth = Math.max(0.1, Math.min(40, fitTarget / Math.max(totalDays, 1)));
    const dayWidth = ganttZoomLevel === 'days' ? 40 : ganttZoomLevel === 'weeks' ? 20 : ganttZoomLevel === 'fit' ? fitDayWidth : 8;
    const headerMode = ganttZoomLevel !== 'fit' ? ganttZoomLevel : (dayWidth >= 18 ? 'days' : dayWidth * 7 >= 44 ? 'weeks' : 'months');
    
    let timeHeaders = '';
    if (headerMode === 'days') {
        let currentDate = new Date(minDate);
        while (currentDate <= maxDate) {
            const dayNum = currentDate.getDate();
            const isWeekend = currentDate.getDay() === 0 || currentDate.getDay() === 6;
            timeHeaders += `<div class="text-xs text-slate-500 text-center ${isWeekend ? 'bg-slate-100' : ''}" style="width: ${dayWidth}px">${dayNum}</div>`;
            currentDate.setDate(currentDate.getDate() + 1);
        }
    } else if (headerMode === 'weeks') {
        let currentDate = new Date(minDate);
        while (currentDate <= maxDate) {
            const weekStart = currentDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
            timeHeaders += `<div class="text-xs text-slate-500 px-1 border-l border-slate-200" style="width: ${7 * dayWidth}px">${weekStart}</div>`;
            currentDate.setDate(currentDate.getDate() + 7);
        }
    } else {
        // The timeline starts at minDate, so the first month is only the part
        // from minDate onwards — otherwise every later month label drifts right.
        // Months too narrow for a name: name every third or sixth one instead.
        const every = dayWidth * 30 >= 26 ? 1 : dayWidth * 90 >= 44 ? 3 : 6;
        let monthNo = 0;
        let currentDate = new Date(minDate);
        while (currentDate <= maxDate) {
            const monthName = currentDate.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
            const daysInMonth = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0).getDate();
            const daysShown = daysInMonth - currentDate.getDate() + 1;
            timeHeaders += `<div class="text-xs text-slate-500 px-1 border-l border-slate-200 font-medium whitespace-nowrap ${every > 1 ? '' : 'overflow-hidden'}" style="width: ${daysShown * dayWidth}px; flex-shrink: 0">${every > 1 ? (monthNo % every === 1 ? monthName : '') : daysShown * dayWidth >= 52 ? monthName : daysShown * dayWidth >= 26 ? monthName.slice(0, 3) : ''}</div>`;
            monthNo++;
            currentDate = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1);
        }
    }
    
    const typeColors = {
        'plan': 'bg-blue-700',
        'data': 'bg-emerald-700',
        'pdsa': 'bg-amber-700',
        'do': 'bg-amber-700',
        'review': 'bg-purple-700',
        'study': 'bg-purple-700',
        'sustain': 'bg-emerald-800',
        'act': 'bg-emerald-800'
    };
    
    container.innerHTML = `
        <div class="flex justify-between items-center mb-4 px-2">
            <div class="flex items-center gap-2">
                <span class="text-xs text-slate-500">Zoom:</span>
                <div class="flex bg-slate-100 rounded-lg p-1">
                    <button onclick="window.setGanttZoom('fit')" class="px-3 py-1 text-xs font-medium rounded ${ganttZoomLevel === 'fit' ? 'bg-white shadow text-rcem-purple' : 'text-slate-600 hover:bg-slate-200'}" title="Fit the whole timeline on screen">Fit All</button>
                    <button onclick="window.setGanttZoom('days')" class="px-3 py-1 text-xs font-medium rounded ${ganttZoomLevel === 'days' ? 'bg-white shadow text-rcem-purple' : 'text-slate-600 hover:bg-slate-200'}">Days</button>
                    <button onclick="window.setGanttZoom('weeks')" class="px-3 py-1 text-xs font-medium rounded ${ganttZoomLevel === 'weeks' ? 'bg-white shadow text-rcem-purple' : 'text-slate-600 hover:bg-slate-200'}">Weeks</button>
                    <button onclick="window.setGanttZoom('months')" class="px-3 py-1 text-xs font-medium rounded ${ganttZoomLevel === 'months' ? 'bg-white shadow text-rcem-purple' : 'text-slate-600 hover:bg-slate-200'}">Months</button>
                </div>
            </div>
            <div class="text-xs text-slate-400">
                ${tasks.length} tasks • ${Math.round(totalDays / 7)} weeks
            </div>
        </div>
        
        <div class="overflow-x-auto border border-slate-200 rounded-lg">
            <div style="min-width: ${Math.floor(totalDays * dayWidth + nameWidth)}px">
                <div class="flex border-b border-slate-200 bg-slate-50 sticky top-0 z-10">
                    <div class="w-28 sm:w-64 flex-shrink-0 px-3 py-2 font-bold text-xs text-slate-500 uppercase border-r border-slate-200">Task</div>
                    <div class="flex-1 flex overflow-hidden">
                        ${timeHeaders}
                    </div>
                </div>
                
                ${tasks.map((t, i) => {
                    const start = localDate(t.start) || minDate;
                    const end = localDate(t.end) || start;
                    const startOffset = Math.max(0, Math.round((start - minDate) / (1000 * 60 * 60 * 24)));
                    const duration = Math.max(1, Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1);
                    
                    const barColor = typeColors[t.type] || 'bg-slate-400';
                    
                    return `
                        <div class="flex border-b border-slate-100 hover:bg-slate-50 group">
                            <div class="w-28 sm:w-64 flex-shrink-0 px-3 py-3 border-r border-slate-100 flex items-center justify-between">
                                <button type="button" onclick="window.openGanttModal(${i})" class="truncate text-sm text-slate-700 flex items-center gap-2 text-left hover:text-rcem-purple" title="Edit: ${escapeHtml(t.name || 'Untitled')}">
                                    ${t.milestone ? '<i data-lucide="flag" class="w-3 h-3 text-amber-500 flex-shrink-0"></i>' : ''}
                                    <span class="truncate">${escapeHtml(t.name || 'Untitled')}</span>
                                </button>
                                <button onclick="window.deleteGanttTask(${i})" aria-label="Delete task" class="gantt-row-delete opacity-0 group-hover:opacity-100 focus:opacity-100 text-slate-300 hover:text-red-500 transition-all flex-shrink-0 ml-2">
                                    <i data-lucide="trash-2" class="w-3 h-3"></i>
                                </button>
                            </div>
                            <div class="flex-1 relative py-2" style="min-height: 32px;">
                                ${t.milestone ? `
                                <div class="absolute w-6 h-6 rounded-sm ${barColor} shadow-sm flex items-center justify-center text-white hover:shadow-md transition-shadow"
                                     style="left: ${Math.max(0, startOffset * dayWidth - 12)}px; top: 4px; transform: rotate(45deg);"
                                     title="Milestone: ${escapeHtml(t.name)} (${escapeHtml(t.start || '')})${t.owner ? ' \u2014 ' + escapeHtml(t.owner) : ''}">
                                    <i data-lucide="flag" class="w-3 h-3" style="transform: rotate(-45deg)"></i>
                                </div>
                                <span class="hidden sm:inline absolute text-[10px] font-medium text-slate-600 whitespace-nowrap" style="left: ${startOffset * dayWidth + 16}px; top: 8px;">${escapeHtml(t.name)}</span>
                                ` : `
                                <div class="absolute h-6 rounded ${barColor} shadow-sm flex items-center ${duration * dayWidth > 24 ? 'px-2' : ''} text-white text-[10px] font-medium overflow-hidden hover:shadow-md transition-shadow"
                                     style="left: ${startOffset * dayWidth}px; width: ${duration * dayWidth}px;"
                                     title="${escapeHtml(t.name)}: ${escapeHtml(t.start || '')} to ${escapeHtml(t.end || '')}${t.owner ? ' (' + escapeHtml(t.owner) + ')' : ''}">
                                    <span class="truncate">${duration > 3 && duration * dayWidth > 24 ? escapeHtml(t.name) : ''}</span>
                                </div>
                                `}
                            </div>
                        </div>
                    `;
                }).join('')}
            </div>
        </div>
        
        <div class="mt-4 flex flex-wrap gap-4 text-xs text-slate-500">
            <div class="flex items-center gap-1"><span class="w-3 h-3 rounded bg-blue-500"></span> Planning</div>
            <div class="flex items-center gap-1"><span class="w-3 h-3 rounded bg-emerald-500"></span> Data Collection</div>
            <div class="flex items-center gap-1"><span class="w-3 h-3 rounded bg-amber-500"></span> PDSA / Do</div>
            <div class="flex items-center gap-1"><span class="w-3 h-3 rounded bg-purple-500"></span> Review / Study</div>
            <div class="flex items-center gap-1"><span class="w-3 h-3 rounded bg-emerald-600"></span> Sustain / Act</div>
        </div>
    `;
    
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

window.setGanttZoom = function(level) {
    ganttZoomLevel = level;
    renderGantt();
};

export function openGanttModal(index = null) {
    const modal = document.getElementById('task-modal');
    if (!modal) return;
    
    const d = state.projectData;
    const task = index !== null ? (d.gantt || [])[index] : null;
    
    document.getElementById('task-index').value = index ?? '';
    document.getElementById('task-delete')?.classList.toggle('hidden', !task || state.isReadOnly);
    document.getElementById('task-name').value = task?.name || '';
    document.getElementById('task-start').value = task?.start || '';
    document.getElementById('task-end').value = task?.end || '';
    document.getElementById('task-type').value = task?.type || 'plan';
    document.getElementById('task-owner').value = task?.owner || '';
    document.getElementById('task-milestone').checked = task?.milestone || false;
    
    const depSelect = document.getElementById('task-dep');
    if (depSelect) {
        const tasks = d.gantt || [];
        depSelect.innerHTML = `<option value="">None</option>` + 
            tasks.map((t, i) => ({ t, i })).filter(({ i }) => i !== index && tasks[i].id).map(({ t, i }) =>
                `<option value="${escapeHtml(t.id)}" ${task?.dependency === t.id ? 'selected' : ''}>${escapeHtml(t.name || `Task ${i + 1}`)}</option>`
            ).join('');
    }
    
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

// ==========================================
// 10. FULL PROJECT VIEW
// ==========================================

// Measures to chart in the Whole Project View: every measure with data.
function fullViewMeasures(d) {
    if (Array.isArray(d.measures) && d.measures.length) return d.measures.filter(m => Array.isArray(m.chartData) && m.chartData.length);
    return (d.chartData || []).length ? [{ name: '', chartData: d.chartData, chartSettings: d.chartSettings || {} }] : [];
}

// First sentences of a long text, up to about `max` characters.
function summarySentences(text, max) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t;
    const parts = t.match(/[^.!?]+[.!?]+/g) || [t];
    let out = '';
    for (const p of parts) { if ((out + p).length > max) break; out += p; }
    return (out || t.slice(0, max).replace(/\s+\S*$/, '')).trim() + (out.length < t.length ? ' \u2026' : '');
}

const PDSA_STATUS_LABELS = { planning: 'Planning', planned: 'Planning', doing: 'Doing', studying: 'Studying', acting: 'Acting', active: 'In progress', complete: 'Complete', completed: 'Complete', abandoned: 'Abandoned' };

// Cycles titled "PDSA 3: …" print in number order under their own title;
// untitled or unnumbered cycles keep their order and get "Cycle n".
function fullViewCycles(pdsa) {
    const num = p => { const m = String(p?.title || '').match(/^\s*(?:pdsa|cycle)\s*(\d+)/i); return m ? +m[1] : null; };
    const list = pdsa.filter(Boolean).map((p, i) => ({ p, i, n: num(p) }));
    if (list.length && list.every(x => x.n !== null)) list.sort((a, b) => a.n - b.n || a.i - b.i);
    return list.map(({ p, i, n }) => ({ p, heading: n !== null ? String(p.title).trim() : `Cycle ${i + 1}: ${p.title || 'Untitled'}` }));
}

// "PLAN: …" at the start of the Plan box repeats the box's own label.
function stripPdsaPrefix(text, label) {
    return String(text || '').replace(new RegExp('^\\s*' + label + '\\s*[:\u2014-]\\s*', 'i'), '').trim();
}

export function renderFullProject() {
    const d = state.projectData;
    if (!d) return;
    
    const container = document.getElementById('full-project-container');
    if (!container) return;
    
    const c = d.checklist || {};
    const pdsa = d.pdsa || [];
    const team = d.teamMembers || [];
    const drivers = d.drivers || { primary: [], secondary: [], changes: [] };
    const stakes = d.stakeholders || [];
    const logs = d.leadershipLogs || [];
    
    container.innerHTML = `
        <div class="bg-white rounded-xl shadow-sm border border-slate-200 print:shadow-none print:border-0">
            <header class="bg-gradient-to-r from-rcem-purple to-indigo-700 text-white p-8 rounded-t-xl print:rounded-none">
                <h1 class="text-3xl font-bold">${escapeHtml(d.meta?.title || 'Untitled QIP')}</h1>
                <p class="text-indigo-200 mt-2">Quality Improvement Project Report</p>
                <div class="mt-4 flex flex-wrap gap-4 text-sm">
                    ${projectAuthor(d) ? `<span><i data-lucide="user" class="w-4 h-4 inline mr-1"></i> ${escapeHtml(projectAuthor(d))}</span>` : ''}
                    <span><i data-lucide="calendar" class="w-4 h-4 inline mr-1"></i> ${new Date().toLocaleDateString('en-GB')}</span>
                    <span><i data-lucide="activity" class="w-4 h-4 inline mr-1"></i> ${(() => { const ms = fullViewMeasures(d); return `${ms.reduce((n, m) => n + m.chartData.length, 0)} data points${ms.length > 1 ? ` across ${ms.length} measures` : ''}`; })()}</span>
                    <span><i data-lucide="refresh-cw" class="w-4 h-4 inline mr-1"></i> ${pdsa.length} PDSA cycles</span>
                </div>
            </header>
            
            <div class="p-8 space-y-8">
                <section class="bg-slate-50 rounded-lg p-6 border-l-4 border-rcem-purple">
                    <h2 class="text-lg font-bold text-slate-800 mb-3">Executive Summary</h2>
                    <p class="text-slate-600 leading-relaxed">
                        ${c.aim ? `<strong>Aim:</strong> ${escapeHtml(c.aim)}` : 'Aim not yet defined.'}
                        ${c.results_analysis ? `<br><br><strong>Key findings:</strong> ${escapeHtml(summarySentences(c.results_analysis, 320))}` : ''}
                    </p>
                </section>
                
                ${c.problem_desc ? `
                    <section>
                        <h2 class="text-xl font-bold text-slate-800 mb-3 flex items-center gap-2">
                            <span class="w-8 h-8 rounded-full bg-red-100 text-red-600 flex items-center justify-center text-sm">1</span>
                            Problem Statement
                        </h2>
                        <p class="text-slate-600 leading-relaxed whitespace-pre-line">${escapeHtml(c.problem_desc)}</p>
                        ${c.problem_context ? `<div class="mt-4 bg-blue-50 border border-blue-200 rounded-lg p-4"><h4 class="font-bold text-blue-800 text-sm uppercase mb-2">Department Context &amp; Setting</h4><p class="text-slate-600 text-sm whitespace-pre-line">${escapeHtml(c.problem_context)}</p></div>` : ''}
                        ${c.problem_evidence ? `<div class="mt-4 bg-amber-50 border border-amber-200 rounded-lg p-4"><h4 class="font-bold text-amber-800 text-sm uppercase mb-2">Baseline Evidence &amp; Data</h4><p class="text-slate-600 text-sm whitespace-pre-line">${escapeHtml(c.problem_evidence)}</p></div>` : ''}
                    </section>
                ` : ''}
                
                ${c.aim ? `
                    <section>
                        <h2 class="text-xl font-bold text-slate-800 mb-3 flex items-center gap-2">
                            <span class="w-8 h-8 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center text-sm">2</span>
                            SMART Aim
                        </h2>
                        <div class="bg-indigo-50 border border-indigo-200 rounded-lg p-4">
                            <p class="text-indigo-900 font-medium italic text-lg">"${escapeHtml(c.aim)}"</p>
                        </div>
                        ${c.aim2 ? `
                        <div class="mt-3 bg-violet-50 border border-violet-200 rounded-lg p-4">
                            <p class="text-xs font-bold text-violet-600 uppercase tracking-wide mb-1">Secondary Aim</p>
                            <p class="text-violet-900 font-medium italic">"${escapeHtml(c.aim2)}"</p>
                        </div>
                        ` : ''}
                    </section>
                ` : ''}
                
                ${(c.outcome_measure || c.process_measure || c.balance_measure) ? `
                    <section>
                        <h2 class="text-xl font-bold text-slate-800 mb-3 flex items-center gap-2">
                            <span class="w-8 h-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-sm">3</span>
                            Family of Measures
                        </h2>
                        <div class="grid grid-cols-1 ${[c.outcome_measure, c.process_measure, c.balance_measure].some(t => String(t || '').length > 300) ? '' : 'md:grid-cols-3'} gap-4">
                            ${c.outcome_measure ? `
                                <div class="bg-emerald-50 border border-emerald-200 rounded-lg p-4">
                                    <h4 class="font-bold text-emerald-800 text-sm uppercase mb-2">Outcome Measure</h4>
                                    <p class="text-emerald-700 text-sm whitespace-pre-line">${escapeHtml(c.outcome_measure)}</p>
                                </div>
                            ` : ''}
                            ${c.process_measure ? `
                                <div class="bg-blue-50 border border-blue-200 rounded-lg p-4">
                                    <h4 class="font-bold text-blue-800 text-sm uppercase mb-2">Process Measure</h4>
                                    <p class="text-blue-700 text-sm whitespace-pre-line">${escapeHtml(c.process_measure)}</p>
                                </div>
                            ` : ''}
                            ${c.balance_measure ? `
                                <div class="bg-amber-50 border border-amber-200 rounded-lg p-4">
                                    <h4 class="font-bold text-amber-800 text-sm uppercase mb-2">Balancing Measure</h4>
                                    <p class="text-amber-700 text-sm whitespace-pre-line">${escapeHtml(c.balance_measure)}</p>
                                </div>
                            ` : ''}
                        </div>
                    </section>
                ` : ''}
                
                ${team.length > 0 ? `
                    <section>
                        <h2 class="text-xl font-bold text-slate-800 mb-3 flex items-center gap-2">
                            <span class="w-8 h-8 rounded-full bg-pink-100 text-pink-600 flex items-center justify-center text-sm">4</span>
                            QI Team
                        </h2>
                        <div class="grid grid-cols-2 md:grid-cols-3 gap-3">
                            ${team.map(m => `
                                <div class="bg-white border border-slate-200 rounded-lg p-3 flex items-center gap-3">
                                    <div class="w-10 h-10 rounded-full bg-gradient-to-br from-pink-400 to-purple-500 text-white flex items-center justify-center font-bold text-sm">
                                        ${escapeHtml((m.name || '?')[0])}
                                    </div>
                                    <div>
                                        <div class="font-medium text-slate-800 text-sm">${escapeHtml(m.name)}</div>
                                        <div class="text-xs text-slate-500">${escapeHtml(m.role || m.grade || '')}</div>
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                        ${(() => {
                            const rc = ensureRaci(d);
                            if (!rc.tasks.length || !rc.people.length) return '';
                            return `<h3 class="font-bold text-slate-700 text-sm mt-5 mb-2">Who does what (RACI chart)</h3>
                                <p class="text-xs text-slate-500 mb-2">R Responsible (does the work) · A Accountable (owns it and signs it off) · C Consulted (asked first) · I Informed (told after)${rc.agreed ? ` · Last agreed with the team ${escapeHtml(formatUkDate(rc.agreed))}` : ''}</p>
                                ${raciTableHTML(d, { compact: true })}`;
                        })()}
                    </section>
                ` : ''}
                
                ${(drivers.primary.length > 0 || drivers.changes.length > 0) ? `
                    <section>
                        <h2 class="text-xl font-bold text-slate-800 mb-3 flex items-center gap-2">
                            <span class="w-8 h-8 rounded-full bg-cyan-100 text-cyan-600 flex items-center justify-center text-sm">5</span>
                            Driver Diagram
                        </h2>
                        <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div>
                                <h4 class="font-bold text-slate-700 text-sm uppercase mb-2">Primary Drivers</h4>
                                <ul class="space-y-1">
                                    ${drivers.primary.map(p => `<li class="text-sm text-slate-600 flex items-start gap-2"><span class="text-blue-500 mt-1">•</span> ${escapeHtml(p)}</li>`).join('')}
                                </ul>
                            </div>
                            <div>
                                <h4 class="font-bold text-slate-700 text-sm uppercase mb-2">Secondary Drivers</h4>
                                <ul class="space-y-1">
                                    ${drivers.secondary.map(s => `<li class="text-sm text-slate-600 flex items-start gap-2"><span class="text-sky-500 mt-1">•</span> ${escapeHtml(s)}</li>`).join('')}
                                </ul>
                            </div>
                            <div>
                                <h4 class="font-bold text-slate-700 text-sm uppercase mb-2">Change Ideas</h4>
                                <ul class="space-y-1">
                                    ${drivers.changes.map(ch => `<li class="text-sm text-slate-600 flex items-start gap-2"><span class="text-emerald-500 mt-1">•</span> ${escapeHtml(ch)}</li>`).join('')}
                                </ul>
                            </div>
                        </div>
                    </section>
                ` : ''}
                
                <!-- ===== FISHBONE DIAGRAM ===== -->
                ${(d.fishbone?.categories?.some(cat => cat.text && (cat.causes || []).length)) ? `
                    <section>
                        <h2 class="text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">
                            <span class="w-8 h-8 rounded-full bg-orange-100 text-orange-600 flex items-center justify-center text-sm font-bold">F</span>
                            Fishbone (Cause &amp; Effect) Diagram
                        </h2>
                        <div class="rounded-xl border border-slate-200 overflow-x-auto mb-3" tabindex="0" role="region" aria-label="Fishbone diagram: scrolls sideways on a small screen">
                            <div class="min-w-[760px]">${fishboneSVG(d.fishbone, fishboneProblem(d, { full: true }), { full: true, fontSize: 17 })}</div>
                        </div>
                    </section>
                ` : ''}

                <!-- ===== 5-WHYS ===== -->
                ${(d.fivewhys?.problem) ? `
                    <section>
                        <h2 class="text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">
                            <span class="w-8 h-8 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center text-sm font-bold">5</span>
                            5-Whys Root Cause Analysis
                        </h2>
                        <div class="space-y-2">
                            <div class="bg-red-50 border-l-4 border-red-500 rounded-r-lg p-4">
                                <div class="text-xs font-bold text-red-700 uppercase mb-1">Problem Statement</div>
                                <p class="text-slate-700 font-medium">${escapeHtml(d.fivewhys.problem)}</p>
                            </div>
                            ${['why1','why2','why3','why4','why5'].filter(k=>d.fivewhys[k]).map((k,i)=>`
                            <div class="flex items-start gap-3 pl-4">
                                <div class="flex-shrink-0 w-7 h-7 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center text-xs font-bold mt-0.5">W${i+1}</div>
                                <div class="bg-white border border-slate-200 rounded-lg p-3 flex-1">
                                    <div class="text-xs font-bold text-slate-500 uppercase mb-0.5">Why ${i+1}</div>
                                    <p class="text-slate-700 text-sm">${escapeHtml(d.fivewhys[k])}</p>
                                </div>
                            </div>`).join('')}
                            ${d.fivewhys.rootCause ? `
                            <div class="bg-emerald-50 border-l-4 border-emerald-500 rounded-r-lg p-4 mt-2">
                                <div class="text-xs font-bold text-emerald-700 uppercase mb-1">Root Cause Identified</div>
                                <p class="text-emerald-800 font-semibold">${escapeHtml(d.fivewhys.rootCause)}</p>
                            </div>` : ''}
                        </div>
                    </section>
                ` : ''}

                <!-- ===== PROCESS MAP ===== -->
                ${(Array.isArray(d.process) && d.process.filter(Boolean).length > 2) ? `
                    <section>
                        <h2 class="text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">
                            <span class="w-8 h-8 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center text-sm font-bold">P</span>
                            Process Map
                        </h2>
                        ${processFlowHTML(d.process)}
                    </section>
                ` : ''}

                <!-- ===== STAKEHOLDER POWER/INTEREST MAP ===== -->
                ${(stakes.length > 0) ? (() => {
                    // Numbered dots (matching the numbered list) spread apart for
                    // display without ever leaving their quadrant, which comes from
                    // the same saved position the Stakeholders page uses.
                    // `band` keeps the dots off the quadrant names along the top and bottom.
                    const pos = layoutStakeholders(stakes, { w: 7, h: 7, pad: 0.6, band: 11 });
                    const dots = stakes.map((sh, idx) => {
                        const q = stakeholderQuadrant(sh);
                        return `<div title="${escapeHtml(sh.name || '')} \u2014 ${q.label}" style="position:absolute;left:${pos[idx].x}%;top:${100 - pos[idx].y}%;transform:translate(-50%,-50%);width:24px;height:24px;border-radius:50%;background:${q.dot};color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.25);z-index:5">${idx + 1}</div>`;
                    }).join('');
                    const quad = (cls, title, sub, pos2) => `<div class="${cls} p-2 flex flex-col ${pos2}"><span class="text-[10px] font-bold">${title}</span><span class="text-[10px]">${sub}</span></div>`;
                    return `
                    <section>
                        <h2 class="text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">
                            <span class="w-8 h-8 rounded-full bg-violet-100 text-violet-600 flex items-center justify-center text-sm font-bold">S</span>
                            Stakeholder Power / Interest Matrix
                        </h2>
                        <div class="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
                            <div class="pl-5 pb-5 relative">
                                <div class="relative rounded-xl border-2 border-slate-200 overflow-hidden" style="aspect-ratio:1">
                                    <div class="absolute inset-0 grid grid-cols-2 grid-rows-2">
                                        ${quad('bg-amber-50 text-amber-700 border-r border-b border-slate-200', 'KEEP SATISFIED', 'High power \u00b7 low interest', '')}
                                        ${quad('bg-red-50 text-red-700 border-b border-slate-200', 'MANAGE CLOSELY', 'High power \u00b7 high interest', 'items-end')}
                                        ${quad('bg-slate-50 text-slate-600 border-r border-slate-200', 'MONITOR', 'Low power \u00b7 low interest', 'justify-end')}
                                        ${quad('bg-blue-50 text-blue-700', 'KEEP INFORMED', 'Low power \u00b7 high interest', 'items-end justify-end')}
                                    </div>
                                    ${dots}
                                </div>
                                <span class="absolute left-0 top-1/2 -translate-y-1/2 -rotate-90 origin-center text-[10px] font-bold text-slate-500 tracking-widest -ml-3">POWER \u2191</span>
                                <span class="absolute bottom-0 left-1/2 -translate-x-1/2 text-[10px] font-bold text-slate-500 tracking-widest">INTEREST \u2192</span>
                            </div>
                            <ol class="space-y-1.5">
                                ${stakes.map((sh, idx) => {
                                    const q = stakeholderQuadrant(sh);
                                    return `<li class="flex items-center gap-3 bg-white border border-slate-100 rounded-lg px-3 py-2">
                                        <span class="w-6 h-6 rounded-full text-white text-[11px] font-bold flex items-center justify-center flex-shrink-0" style="background:${q.dot}">${idx + 1}</span>
                                        <div class="flex-1 min-w-0">
                                            <div class="font-medium text-sm text-slate-800 break-words">${escapeHtml(sh.name || '')}</div>
                                            ${[sh.role, sh.organisation].filter(Boolean).length ? `<div class="text-xs text-slate-400 break-words">${escapeHtml([sh.role, sh.organisation].filter(Boolean).join(' \u2014 '))}</div>` : ''}
                                        </div>
                                        <span class="text-[10px] font-bold px-2 py-1 rounded-full flex-shrink-0 ${q.chip}">${q.label}</span>
                                    </li>`;
                                }).join('')}
                            </ol>
                        </div>
                    </section>`;
                })() : ''}

                ${pdsa.length > 0 ? `
                    <section>
                        <h2 class="text-xl font-bold text-slate-800 mb-3 flex items-center gap-2">
                            <span class="w-8 h-8 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center text-sm">6</span>
                            PDSA Cycles (${pdsa.length})
                        </h2>
                        <div class="space-y-4">
                            ${fullViewCycles(pdsa).map(({ p, heading }) => `
                                <div class="border border-slate-200 rounded-lg overflow-hidden">
                                    <div class="bg-slate-50 px-4 py-2 border-b border-slate-200 flex justify-between items-center gap-3">
                                        <h4 class="font-bold text-slate-800">${escapeHtml(heading)}</h4>
                                        <span class="text-xs text-slate-500 whitespace-nowrap">${escapeHtml([PDSA_STATUS_LABELS[p.status] || '', (p.startDate || p.start) ? formatUkDate(p.startDate || p.start) : '', PDSA_DECISION_LABELS[pdsaDecision(p)] ? 'Decision: ' + PDSA_DECISION_LABELS[pdsaDecision(p)] : ''].filter(Boolean).join(' \u00b7 '))}</span>
                                    </div>
                                    ${String(p.prediction || '').trim() ? `<div class="px-3 py-2 border-b border-slate-200 bg-white"><span class="text-[10px] font-bold text-slate-500 uppercase">Prediction</span> <span class="text-xs text-slate-600 whitespace-pre-line">${escapeHtml(p.prediction)}</span></div>` : ''}
                                    <div class="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 divide-slate-200">
                                        ${[['Plan', p.plan || p.desc, 'blue'], ['Do', p.do, 'amber'], ['Study', p.study, 'purple'], ['Act', p.act, 'emerald']].map(([label, text, col], k) => `
                                        <div class="p-3 bg-${col}-50/30 ${k % 2 === 0 ? 'sm:border-r' : ''} ${k < 2 ? 'sm:border-b' : ''} border-slate-200">
                                            <div class="text-[10px] font-bold text-${col}-600 uppercase mb-1">${label}</div>
                                            <p class="text-xs text-slate-600 whitespace-pre-line">${escapeHtml(stripPdsaPrefix(text, label) || 'Not documented')}</p>
                                        </div>`).join('')}
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    </section>
                ` : ''}
                
                <section>
                    <h2 class="text-xl font-bold text-slate-800 mb-3 flex items-center gap-2">
                        <span class="w-8 h-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-sm">7</span>
                        Results
                    </h2>
                    ${fullViewMeasures(d).map((m, i) => `
                        <div class="bg-slate-50 rounded-lg p-4 mb-4">
                            ${fullViewMeasures(d).length > 1 ? `<h4 class="text-sm font-bold text-slate-700 mb-2">${escapeHtml(m.name || 'Measure ' + (i + 1))}</h4>` : ''}
                            <div class="relative h-[360px]"><canvas id="full-view-chart-canvas-${i}"></canvas></div>
                        </div>`).join('') || '<div class="bg-slate-50 rounded-lg p-6 text-sm text-slate-400 text-center mb-4">No data collected yet.</div>'}
                    ${c.results_analysis ? `
                        <div class="bg-slate-50 rounded-lg p-4">
                            <h4 class="font-bold text-slate-700 text-sm mb-2">Analysis</h4>
                            <p class="text-slate-600 text-sm leading-relaxed whitespace-pre-line">${escapeHtml(c.results_analysis)}</p>
                        </div>
                    ` : ''}
                </section>
                
                ${(c.lit_review || (c.referencesList || []).some(r => r && (r.title || r.authors))) ? `
                    <section>
                        <h2 class="text-xl font-bold text-slate-800 mb-3 flex items-center gap-2">
                            <span class="w-8 h-8 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center text-sm">8</span>
                            Literature Review
                        </h2>
                        ${c.lit_review ? `<p class="text-slate-600 leading-relaxed whitespace-pre-line">${escapeHtml(c.lit_review)}</p>` : ''}
                        ${(c.referencesList || []).some(r => r && (r.title || r.authors)) ? `
                        <h4 class="font-bold text-slate-700 text-sm mt-4 mb-2">References</h4>
                        <ol class="list-decimal pl-5 space-y-1.5 text-sm text-slate-600">
                            ${(c.referencesList || []).filter(r => r && (r.title || r.authors)).map(r => `<li>${escapeHtml([r.authors, r.year ? (/[()]/.test(String(r.year)) ? String(r.year).trim() : '(' + String(r.year).trim() + ')') : '', r.title].filter(Boolean).join(' '))}${r.keyFinding ? `<span class="block text-xs text-slate-500">${escapeHtml(r.keyFinding)}</span>` : ''}</li>`).join('')}
                        </ol>` : ''}
                    </section>
                ` : ''}
                
                ${c.ethics ? `
                    <section>
                        <h2 class="text-xl font-bold text-slate-800 mb-3 flex items-center gap-2">
                            <span class="w-8 h-8 rounded-full bg-purple-100 text-purple-600 flex items-center justify-center text-sm">9</span>
                            Ethics & Governance
                        </h2>
                        <p class="text-slate-600 leading-relaxed whitespace-pre-line">${escapeHtml(c.ethics)}</p>
                    </section>
                ` : ''}
                
                ${logs.length > 0 ? `
                    <section>
                        <h2 class="text-xl font-bold text-slate-800 mb-3 flex items-center gap-2">
                            <span class="w-8 h-8 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center text-sm">10</span>
                            Leadership Engagement
                        </h2>
                        <div class="border border-slate-200 rounded-lg overflow-hidden">
                            <table class="w-full text-sm">
                                <thead class="bg-slate-50">
                                    <tr>
                                        <th class="px-3 py-2 text-left text-xs font-medium text-slate-500 uppercase">Date</th>
                                        <th class="px-3 py-2 text-left text-xs font-medium text-slate-500 uppercase">Activity</th>
                                    </tr>
                                </thead>
                                <tbody class="divide-y divide-slate-100">
                                    ${logs.map(l => `
                                        <tr>
                                            <td class="px-3 py-2 text-slate-600 font-mono text-xs whitespace-nowrap align-top">${escapeHtml(l.date ? formatUkDate(l.date) : '')}</td>
                                            <td class="px-3 py-2 text-slate-600 whitespace-pre-line">${escapeHtml(l.note || '')}</td>
                                        </tr>
                                    `).join('')}
                                </tbody>
                            </table>
                        </div>
                    </section>
                ` : ''}
                
                ${c.learning_points ? `
                    <section>
                        <h2 class="text-xl font-bold text-slate-800 mb-3 flex items-center gap-2">
                            <span class="w-8 h-8 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center text-sm">11</span>
                            Key Learning Points
                        </h2>
                        <p class="text-slate-600 leading-relaxed whitespace-pre-line">${escapeHtml(c.learning_points)}</p>
                    </section>
                ` : ''}
                
                ${c.sustainability ? `
                    <section>
                        <h2 class="text-xl font-bold text-slate-800 mb-3 flex items-center gap-2">
                            <span class="w-8 h-8 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center text-sm">12</span>
                            Sustainability Plan
                        </h2>
                        <p class="text-slate-600 leading-relaxed whitespace-pre-line">${escapeHtml(c.sustainability)}</p>
                    </section>
                ` : ''}

                <!-- ===== GANTT TIMELINE ===== -->
                ${(d.gantt?.length > 0) ? `
                    <section>
                        <h2 class="text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">
                            <span class="w-8 h-8 rounded-full bg-orange-100 text-orange-600 flex items-center justify-center text-sm font-bold">G</span>
                            Project Timeline
                        </h2>
                        ${ganttSummaryHTML(d.gantt)}
                    </section>
                ` : ''}

                <!-- ===== SURVEYS ===== -->
                ${(d.surveys?.length > 0) ? `
                    <section>
                        <h2 class="text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">
                            <span class="w-8 h-8 rounded-full bg-pink-100 text-pink-600 flex items-center justify-center text-sm font-bold">Q</span>
                            Surveys &amp; Patient Feedback (${d.surveys.length})
                        </h2>
                        <div class="space-y-3">
                            ${d.surveys.map((sv,i)=>`
                            <div class="bg-white border border-slate-200 rounded-xl p-4">
                                <div class="flex items-center justify-between mb-2">
                                    <h4 class="font-bold text-slate-800">${escapeHtml(sv.title||sv.name||'Survey '+(i+1))}</h4>
                                    <span class="text-xs text-slate-400">${escapeHtml(sv.date||sv.createdAt||'')}</span>
                                </div>
                                ${(Array.isArray(sv.responses) ? sv.responses.length : Number(sv.responses) || 0) ? `<p class="text-sm text-slate-600">Responses: ${Array.isArray(sv.responses) ? sv.responses.length : Number(sv.responses)}</p>` : ''}
                                ${sv.summary ? `<p class="text-sm text-slate-600 mt-1 whitespace-pre-line">${escapeHtml(sv.summary)}</p>` : ''}
                            </div>`).join('')}
                        </div>
                    </section>
                ` : ''}


            </div>

            <footer class="bg-slate-50 px-8 py-4 rounded-b-xl border-t border-slate-200 print:bg-white">
                <div class="flex justify-between items-center text-xs text-slate-500">
                    <span>Generated by QIP Assist (EM Evidence)</span>
                    <span>${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
                </div>
            </footer>
        </div>
    `;
    
    setTimeout(() => {
        if (window.renderFullViewChart) window.renderFullViewChart();
    }, 100);
    
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

// ==========================================
// 11. PUBLISH VIEW
// ==========================================

export function renderPublish(mode = 'abstract') {
    const d = state.projectData;
    if (!d) return;
    
    const content = document.getElementById('publish-content');
    if (!content) return;
    
    if (mode === 'qiat') mode = 'abstract';   // the EM QIAT form now lives only on SLO 11 Sign-off
    ['abstract', 'report'].forEach(m => {
        const btn = document.getElementById(`btn-mode-${m}`);
        if (btn) {
            btn.className = mode === m
                ? "px-3 py-1 text-sm font-bold rounded bg-white shadow text-rcem-purple"
                : "px-3 py-1 text-sm font-bold rounded text-slate-500 hover:bg-slate-200";
        }
    });
    
    const qiatNote = `<div class="mb-4 text-sm text-slate-600 flex items-center gap-2 bg-indigo-50 border border-indigo-100 rounded-lg p-3"><i data-lucide="clipboard-check" class="w-4 h-4 text-indigo-500 flex-shrink-0"></i><span>Looking for the EM QIAT form? It is on <button onclick="window.router('supervisor')" class="font-bold text-indigo-700 underline">SLO 11 Sign-off</button>, where your supervisor reviews it.</span></div>`;
    if (mode === 'abstract') {
        content.innerHTML = qiatNote + renderAbstractForm(d);
    } else {
        content.innerHTML = qiatNote + renderReportForm(d);
    }
    
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

// Helper: empty state placeholder for QIAT text fields 
function wc(t) { return t ? t.split(/\s+/).filter(w => w.length > 0).length : 0; }
const ABSTRACT_DRAFT_NOTE = 'Still a draft: replace the parts in [square brackets] before you submit it.';
const ABSTRACT_IDS = ['abs-bg', 'abs-methods', 'abs-results', 'abs-conc'];
function renderAbstractForm(d) {
    const c = d.checklist || {};
    const pdsa = d.pdsa || [];
    const wordLimit = 250;

    // Default values for each section from existing project data if not yet saved separately
    const bgDefault = c.abstract_background || `${c.problem_desc || '[Problem statement — describe the gap between current and desired state]'}`;
    const methodsDefault = c.abstract_methods || `We used the Model for Improvement with ${pdsa.length} PDSA cycle${pdsa.length !== 1 ? 's' : ''}. ${primaryChartData(d).length} data points were collected. Outcome measure: ${c.outcome_measure || '[outcome measure]'}. Process measure: ${c.process_measure || '[process measure]'}.`;
    const resultsDefault = c.abstract_results || c.results_analysis || '[Analysis showing pre/post intervention data, any special cause variation detected, percentage improvement achieved]';
    const conclusionsDefault = c.abstract_conclusions || c.learning_points || '[Key learning points and implications for practice]';

    const totalWC = wc(bgDefault) + wc(methodsDefault) + wc(resultsDefault) + wc(conclusionsDefault);

    const sections = [
        { id: 'abs-bg',      field: 'abstract_background',   label: 'Background',   color: 'blue',   val: bgDefault,          hint: 'Why is this important? What is the problem and gap from standard?' },
        { id: 'abs-methods', field: 'abstract_methods',      label: 'Methods',      color: 'purple', val: methodsDefault,     hint: 'QI methodology, measures used, number of PDSA cycles, data collected.' },
        { id: 'abs-results', field: 'abstract_results',      label: 'Results',      color: 'amber',  val: resultsDefault,     hint: 'Pre/post data, run chart signals, percentage improvement achieved.' },
        { id: 'abs-conc',    field: 'abstract_conclusions',  label: 'Conclusions',  color: 'emerald',val: conclusionsDefault,  hint: 'Key learning, sustainability plan, spread potential.' }
    ];

    return `
        <div class="bg-white rounded-xl shadow-sm border border-slate-200 p-8">
            <div class="flex justify-between items-start mb-6">
                <div>
                    <h2 class="text-xl font-bold text-slate-800">Conference abstract</h2>
                    <p class="text-slate-500 text-sm">Background, methods, results and conclusions in 250 words. Check the word limit and headings of the conference you are submitting to.</p>
                </div>
                <button onclick="window.copyReport('abstract')" class="bg-rcem-purple text-white px-4 py-2 rounded-lg flex items-center gap-2 whitespace-nowrap flex-shrink-0">
                    <i data-lucide="copy" class="w-4 h-4"></i> Copy All
                </button>
            </div>

            <div class="mb-4">
                <label class="block text-sm font-medium text-slate-700 mb-1">Title</label>
                <div class="bg-slate-50 p-3 rounded border border-slate-200 font-bold">${escapeHtml(d.meta?.title || 'Untitled QIP')}</div>
            </div>

            <div class="mb-4 flex justify-between items-center">
                <span class="text-sm text-slate-500">Total word count: <span id="abstract-word-count" class="${totalWC > wordLimit ? 'text-red-500 font-bold' : 'text-emerald-500 font-bold'}">${totalWC}</span> / ${wordLimit}</span>
                <span id="abstract-limit-badge">${totalWC > wordLimit ? '<span class="text-xs text-red-500">⚠️ Over limit</span>' : '<span class="text-xs text-emerald-500">✓ Within limit</span>'}</span>
            </div>

            <p id="abstract-draft-note" class="${/\[/.test(sections.map(s => s.val).join('')) ? '' : 'hidden'} mb-4 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">${ABSTRACT_DRAFT_NOTE}</p>

            <div class="space-y-4">
                ${sections.map(s => {
                    const wCount = wc(s.val);
                    return `
                    <div class="border border-${s.color}-200 rounded-xl overflow-hidden">
                        <div class="bg-${s.color}-50 px-4 py-2 flex flex-wrap justify-between items-center gap-x-3 gap-y-1">
                            <label for="${s.id}" class="text-xs font-bold text-${s.color}-700 uppercase tracking-wider">${s.label}</label>
                            <div class="flex items-center gap-2">
                                <span class="text-xs text-slate-400">${s.hint}</span>
                                <span class="text-xs font-mono ${wCount > 80 ? 'text-amber-600' : 'text-slate-400'}" id="wc-${s.id}">${wCount}w</span>
                            </div>
                        </div>
                        <textarea id="${s.id}"
                            class="w-full p-4 text-sm leading-relaxed bg-white border-none focus:outline-none focus:ring-2 focus:ring-${s.color}-300 resize-none"
                            rows="4"
                            spellcheck="true"
                            oninput="window.onAbstractSectionInput('${s.field}', '${s.id}', this.value)">${escapeHtml(s.val)}</textarea>
                    </div>`;
                }).join('')}
            </div>

            <div class="mt-4 bg-blue-50 border border-blue-200 rounded-lg p-4">
                <h4 class="font-bold text-blue-800 text-sm mb-2">Submission Tips</h4>
                <ul class="text-sm text-blue-700 space-y-1">
                    <li>• <strong>250 words total</strong> across all four sections is a common limit; conferences differ, so check the call for abstracts</li>
                    <li>• <strong>Background</strong> should name the standard or guideline you measured against</li>
                    <li>• <strong>Results</strong> should include your run chart signals and % improvement</li>
                    <li>• Edit each section directly — changes are saved automatically</li>
                </ul>
            </div>
        </div>
    `;
}

function renderReportForm(d) {
    return `
        <div class="bg-white rounded-xl shadow-sm border border-slate-200 p-8">
            <div class="flex justify-between items-start mb-6">
                <div>
                    <h2 class="text-xl font-bold text-slate-800">Project report</h2>
                    <p class="text-slate-500 text-sm">A structure for a departmental report, presentation or poster. It is not assessed: the EM QIAT form on SLO 11 Sign-off is.</p>
                </div>
                <div class="flex gap-2">
                    <button onclick="window.exportPPTX()" class="bg-amber-500 text-white px-4 py-2 rounded-lg flex items-center gap-2">
                        <i data-lucide="presentation" class="w-4 h-4"></i> PowerPoint
                    </button>
                    <button onclick="window.printPosterOnly()" class="bg-slate-200 text-slate-700 px-4 py-2 rounded-lg flex items-center gap-2">
                        <i data-lucide="download" class="w-4 h-4"></i> Report PDF
                    </button>
                </div>
            </div>
            
            <div class="space-y-4">
                <div class="bg-slate-50 rounded-lg p-4">
                    <h4 class="font-bold text-slate-700 mb-2">Suggested Report Structure</h4>
                    <ol class="text-sm text-slate-600 space-y-2 list-decimal list-inside">
                        <li><strong>Title & Author(s)</strong> - Project name and team</li>
                        <li><strong>Background</strong> - Context and rationale</li>
                        <li><strong>Problem Statement</strong> - Gap analysis</li>
                        <li><strong>Aim</strong> - SMART aim</li>
                        <li><strong>Measures</strong> - Outcome, process, balancing</li>
                        <li><strong>Diagnosis</strong> - Root cause analysis (Fishbone/Driver diagram)</li>
                        <li><strong>Interventions</strong> - Change ideas tested</li>
                        <li><strong>PDSA Cycles</strong> - Tests of change</li>
                        <li><strong>Results</strong> - Run/SPC charts with analysis</li>
                        <li><strong>Learning</strong> - What worked, what didn't</li>
                        <li><strong>Sustainability</strong> - How gains will be maintained</li>
                        <li><strong>References</strong> - Evidence base</li>
                    </ol>
                </div>
                
                <div class="bg-emerald-50 border border-emerald-200 rounded-lg p-4">
                    <h4 class="font-bold text-emerald-800 text-sm mb-2 flex items-center gap-2">
                        <i data-lucide="lightbulb" class="w-4 h-4"></i>
                        Tip
                    </h4>
                    <p class="text-sm text-emerald-700">
                        Use the <strong>Whole Project View</strong> tab to see your complete project in report format,
                        or export to PowerPoint for a presentation-ready format.
                    </p>
                </div>
            </div>
        </div>
    `;
}

export function copyReport(type) {
    let content = '';
    
    if (type === 'qiat') {
        content = emqiatPlainText(state.projectData);
    } else if (type === 'abstract') {
        // Try new structured abstract (4 sections) first, fall back to old single textarea
        const secIds = ABSTRACT_IDS;
        const secLabels = ['Background', 'Methods', 'Results', 'Conclusions'];
        const hasStructured = document.getElementById('abs-bg');
        if (hasStructured) {
            content = secIds.map((id, i) => {
                const el = document.getElementById(id);
                const text = el?.tagName === 'TEXTAREA' ? el.value : (el?.innerText || '');
                return text.trim() ? `${secLabels[i]}:\n${text.trim()}` : '';
            }).filter(Boolean).join('\n\n');
            const title = (state.projectData?.meta?.title || '').trim();
            if (title) content = `${title}\n\n${content}`;
        } else {
            const absEl = document.getElementById('abstract-content');
            content = (absEl?.tagName === 'TEXTAREA' ? absEl.value : absEl?.innerText) || '';
        }
    } else {
        content = document.getElementById('report-content')?.innerText || '';
    }
    
    navigator.clipboard.writeText(content).then(() => {
        if (type === 'abstract' && content.includes('[')) showToast('Copied, but it still has [square brackets] to fill in', 'warning');
        else showToast('Copied', 'success');
    }).catch(() => {
        showToast('Could not copy. Select the text and copy it yourself.', 'error');
    });
}

export function openPortfolioExport() {
    showToast('Opening export options...', 'info');
    window.router('publish');
}

// Export specific functions required by global context in app.js
export const calcGreen = calculateCarbonSavings;
export const calcMoney = calculateCarbonSavings;
export const calcTime = calculateCarbonSavings;
export const calcEdu = calculateCarbonSavings;

// ==========================================
// 12. FISHBONE HELPERS
// ==========================================

export function toggleToolList() {
    if (window.toggleToolHelp) window.toggleToolHelp();
}

export function updateFishCat(index, value) {
    if (!state.projectData.fishbone) return;
    state.projectData.fishbone.categories[index].text = value;
    if (window.saveData) window.saveData();
}

export function updateFishCause(catIndex, causeIndex, value) {
    if (!state.projectData.fishbone) return;
    const cat = state.projectData.fishbone.categories[catIndex];
    if (cat && cat.causes && cat.causes[causeIndex]) {
        if (typeof cat.causes[causeIndex] === 'string') {
            cat.causes[causeIndex] = { text: value };
        } else {
            cat.causes[causeIndex].text = value;
        }
        if (window.saveData) window.saveData();
    }
}

export function addFishCause(catIndex) {
    if (!state.projectData.fishbone) return;
    const cat = state.projectData.fishbone.categories[catIndex];
    if (!cat.causes) cat.causes = [];
    cat.causes.push({ text: 'New cause', x: 50, y: 50 });
    if (window.saveData) window.saveData();
    renderTools();
}

export function removeFishCause(catIndex, causeIndex) {
    if (!state.projectData.fishbone) return;
    state.projectData.fishbone.categories[catIndex].causes.splice(causeIndex, 1);
    if (window.saveData) window.saveData();
    renderTools();
}

// ==========================================
// 13. MODALS AND EXTENDED TOOLS
// ==========================================

export function openTopicBank() {
    const modal = document.getElementById('topic-bank-modal');
    const list = document.getElementById('topic-list');
    const search = document.getElementById('topic-search');
    if (!modal || !list || !search) return;

    const renderList = (filter = "") => {
        const f = filter.toLowerCase();
        const filtered = STARTER_PROJECTS.filter(t => [t.title, t.area, t.problem, t.outcome].join(' ').toLowerCase().includes(f));
        list.innerHTML = filtered.length ? filtered.map(t => starterCardHtml(t, escapeHtml)).join('')
            : '<p class="text-sm text-slate-400 p-3">Nothing matches. Try a broader word, such as "time" or "older".</p>';
    };

    search.oninput = (e) => renderList(e.target.value);
    renderList();
    
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

export function selectTopic(id) {
    const d = state.projectData;
    if (!d) return;
    const c = d.checklist || {};
    const hasWords = ['problem_desc', 'aim', 'outcome_measure'].some(k => String(c[k] || '').trim());
    let overwrite = false;
    if (hasWords) {
        overwrite = window.confirm('Replace what you have already written (problem, aim, measures, drivers and change ideas) with this starter? Cancel keeps your words and only fills the blanks.');
    }
    if (!applyStarterProject(id, overwrite)) return;
    // Any open editor shows the new text straight away
    const fill = (elId, val) => { const el = document.getElementById(elId); if (el) el.value = val || ''; };
    fill('check-problem', d.checklist.problem_desc);
    fill('onboarding-problem', d.checklist.problem_desc);
    fill('check-aim', d.checklist.aim);
    fill('onboarding-aim', d.checklist.aim);
    document.getElementById('topic-bank-modal').classList.add('hidden');
    const t = document.getElementById('project-header-title');
    if (t && d.meta?.title) t.textContent = d.meta.title;
    if (document.getElementById('check-problem')) renderChecklist();
}

// Baseline points so far on the primary measure (phase-tagged, pre-PDSA or first 12)
window.baselinePointCount = function () {
    const d = state.projectData;
    if (!d) return 0;
    const pts = primaryChartData(d).slice().sort((a, b) => new Date(a.date) - new Date(b.date));
    return chooseBaseline(pts, d.pdsa || []).count;
};

window.refreshAimCoach = function (textareaId, boxId) {
    const el = document.getElementById(textareaId);
    const box = document.getElementById(boxId);
    if (!el || !box) return;
    const d = state.projectData || {};
    box.innerHTML = coachHtml(coachAim(el.value, { rotationEnd: d.meta?.rotationEnd, arcpDate: d.meta?.arcpDate, baselineCount: window.baselinePointCount() }), escapeHtml);
};

export function openSmartAimBuilder() {
    const modal = document.getElementById('smart-aim-modal');
    if (!modal) return;
    
    // Clear the values each time it's opened to ensure clean building process
    document.getElementById('smart-direction').value = 'increase';
    document.getElementById('smart-measure').value = '';
    document.getElementById('smart-baseline').value = window.baselinePointCount() >= QI.BASELINE_MIN ? '' : '[to be measured]';
    document.getElementById('smart-target').value = '';
    document.getElementById('smart-timeframe').value = '';
    document.getElementById('smart-setting').value = 'the Emergency Department';
    // A live example date, about five months ahead (the old placeholder said "June 2024")
    const ahead = new Date(); ahead.setMonth(ahead.getMonth() + 5);
    document.getElementById('smart-timeframe').placeholder = 'e.g. end of ' + ahead.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    
    const updatePreview = () => {
        const dir = document.getElementById('smart-direction').value;
        const measure = document.getElementById('smart-measure').value || '[measure]';
        const baseline = document.getElementById('smart-baseline').value || '[baseline]';
        const target = document.getElementById('smart-target').value || '[target]';
        const timeframe = document.getElementById('smart-timeframe').value || '[timeframe]';
        const setting = document.getElementById('smart-setting').value || '[setting]';
        
        document.getElementById('smart-preview').textContent = `To ${dir} ${measure} from ${baseline} to ${target} by ${timeframe} in ${setting}.`;
        const coachBox = document.getElementById('smart-coach');
        if (coachBox) {
            const d = state.projectData || {};
            const filledAny = [measure, baseline, target, timeframe].some(v => !/^\[.*\]$/.test(v));
            coachBox.innerHTML = filledAny ? coachHtml(coachAim(document.getElementById('smart-preview').textContent, { rotationEnd: d.meta?.rotationEnd, arcpDate: d.meta?.arcpDate, baselineCount: window.baselinePointCount() }), escapeHtml) : '';
        }
    };
    
    ['smart-direction', 'smart-measure', 'smart-baseline', 'smart-target', 'smart-timeframe', 'smart-setting'].forEach(id => {
        document.getElementById(id).addEventListener('input', updatePreview);
    });
    
    updatePreview();
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

export function saveConstructedSmartAim(confirmed) {
    const aim = document.getElementById('smart-preview').textContent;
    if (!(document.getElementById('smart-measure').value || '').trim()) {
        showToast('Type what you are measuring first, so the aim says something.', 'error');
        document.getElementById('smart-measure').focus();
        return;
    }
    // The builder starts blank, so saving used to replace an aim that was
    // already written without a word. Ask first.
    const current = ((state.projectData && state.projectData.checklist && state.projectData.checklist.aim) || '').trim();
    if (current && current !== aim && confirmed !== true && window.showConfirmDialog) {
        window.showConfirmDialog(`Replace your current aim with this one? Your current aim is: "${current.length > 160 ? current.slice(0, 160) + '…' : current}"`, () => saveConstructedSmartAim(true), 'Replace aim', 'Replace your aim?');
        return;
    }
    const aimInput = document.getElementById('check-aim');
    if(aimInput) aimInput.value = aim;
    const wizardAim = document.getElementById('onboarding-aim');
    if (wizardAim) { wizardAim.value = aim; if (window.onboardingAimChanged) window.onboardingAimChanged(); }
    window.saveChecklistField('aim', aim);
    document.getElementById('smart-aim-modal').classList.add('hidden');
    showToast("SMART Aim saved", "success");
    if (document.getElementById('check-aim')) renderChecklist();
}

export async function openGoldenThreadValidator() {
    const modal = document.getElementById('golden-thread-modal');
    const content = document.getElementById('golden-thread-content');
    if (!modal || !content) return;
    
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    
    content.innerHTML = `
        <div class="flex flex-col items-center justify-center py-12">
            <i data-lucide="loader-2" class="w-8 h-8 text-rcem-purple animate-spin mb-4"></i>
            <p class="text-slate-600 font-medium">Validating Golden Thread...</p>
        </div>
    `;
    if (typeof lucide !== 'undefined') lucide.createIcons();

    if (window.runGoldenThreadValidator && window.hasAI && window.hasAI()) {
        try {
            const result = await window.runGoldenThreadValidator(state.projectData);
            if (result) {
                const score = Math.max(0, Math.min(100, Math.round(Number(result.overallScore) || 0)));
                const scoreColor = score >= 80 ? 'text-emerald-500' : (score >= 50 ? 'text-amber-500' : 'text-red-500');
                
                // AI output is untrusted: escape it, and read the status loosely.
                const renderRow = (label, data) => {
                    if (!data) return '';
                    const st = String(data.status || '').toLowerCase();
                    const status = /pass|met|good|strong/.test(st) ? 'pass' : /warn|partial|amber/.test(st) ? 'warning' : 'fail';
                    const icon = status === 'pass' ? 'check-circle' : (status === 'warning' ? 'alert-triangle' : 'x-circle');
                    const color = status === 'pass' ? 'text-emerald-500' : (status === 'warning' ? 'text-amber-500' : 'text-red-500');
                    return `
                        <div class="flex items-start gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200">
                            <i data-lucide="${icon}" class="w-5 h-5 ${color} flex-shrink-0 mt-0.5"></i>
                            <div>
                                <h4 class="text-sm font-bold text-slate-800">${label}</h4>
                                <p class="text-xs text-slate-600 mt-1">${escapeHtml(String(data.comment || ''))}</p>
                            </div>
                        </div>
                    `;
                };

                content.innerHTML = `
                    <div class="text-center mb-6">
                        <div class="text-4xl font-black ${scoreColor}">${score}/100</div>
                        <div class="text-sm text-slate-500 font-medium uppercase tracking-wide mt-1">Coherence Score</div>
                    </div>
                    <div class="bg-indigo-50 border border-indigo-200 p-4 rounded-lg mb-6">
                        <h4 class="text-xs font-bold text-indigo-800 uppercase mb-1">Top Recommendation</h4>
                        <p class="text-sm text-indigo-900">${escapeHtml(String(result.topRecommendation || ''))}</p>
                    </div>
                    <div class="space-y-3">
                        ${renderRow('Aim addresses problem', result.aimAddressesProblem)}
                        ${renderRow('Drivers relate to aim', result.driversRelateToAim)}
                        ${renderRow('Change ideas map to drivers', result.changeIdeasMapToDrivers)}
                        ${renderRow('Measures capture aim', result.measuresCaptureAim)}
                        ${renderRow('PDSA tests change ideas', result.pdsaTestsChangeIdeas)}
                        ${renderRow('Data adequate for rules', result.dataAdequate)}
                        ${renderRow('Sustainability planned', result.sustainabilityPlan)}
                    </div>
                    <div class="mt-4 pt-4 border-t border-slate-100 text-xs text-slate-400">
                        This is an AI coherence check on your project's logic (does A lead to B). The only assessed output is the EM QIAT form:
                        check it question by question on
                        <button onclick="document.getElementById('golden-thread-modal').classList.add('hidden'); window.router('supervisor')" class="font-bold text-rcem-purple hover:underline">SLO 11 Sign-off</button>.
                    </div>
                `;
            } else {
                content.innerHTML = `<div class="p-6 text-center text-red-500">Validation failed. Please try again.</div>`;
            }
        } catch (error) {
            content.innerHTML = `<div class="p-6 text-center text-red-500">Validation error: ${escapeHtml(String(error?.message || error))}</div>`;
        }
    } else {
        content.innerHTML = `
            <div class="p-6 text-center text-slate-600 flex flex-col items-center">
                <i data-lucide="key" class="w-8 h-8 text-slate-400 mb-3"></i>
                <p>The Golden Thread Validator requires AI features to be enabled.</p>
                <button onclick="document.getElementById('golden-thread-modal').classList.add('hidden'); window.openGlobalSettings()" class="mt-4 bg-rcem-purple text-white px-4 py-2 rounded font-bold">Configure AI Settings</button>
            </div>
        `;
    }
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

// Attach these to window so they are accessible from index.html buttons
window.openTopicBank = openTopicBank;
window.selectTopic = selectTopic;
window.openSmartAimBuilder = openSmartAimBuilder;
window.saveConstructedSmartAim = saveConstructedSmartAim;
window.openGoldenThreadValidator = openGoldenThreadValidator;

// ==========================================
// 14. HELP & TOUR
// ==========================================

export function showHelp() {
    showToast("QI Coach: Start with Define & Measure, then build your Driver Diagram, add data, and document PDSA cycles.", "info");
}

export function startTour(_retried) {
    // The tour points at sidebar items, which are disabled until a project is open
    if (!state.projectData) {
        if (state.isDemoMode && typeof window.openDemoProject === 'function' && !_retried) {
            window.openDemoProject();
            setTimeout(() => startTour(true), 600);
            return;
        }
        showToast("Open a project first, then start the guided tour.", "info");
        return;
    }
    // driver.js 1.x IIFE build exposes the factory at window.driver.js.driver
    const driverFactory = window.driver?.js?.driver || window.driver?.driver;
    if (typeof driverFactory !== 'function') {
        showToast("Guided tour unavailable — check your internet connection and try again.", "info");
        return;
    }
    // Every step points at a sidebar item. On a phone the sidebar is a closed
    // drawer, and a collapsed group hides its items, so the highlight landed on
    // an invisible 0×0 box in the corner. Open the drawer and expand the groups
    // first, and close the drawer again when the tour ends.
    const sidebar = document.getElementById('app-sidebar');
    const openedDrawer = !!sidebar && sidebar.offsetParent === null && typeof window.openMobileMenu === 'function';
    if (openedDrawer) window.openMobileMenu();
    if (typeof window.toggleNavGroup === 'function') {
        ['plan', 'diagnose', 'test', 'manage', 'review'].forEach(g => window.toggleNavGroup(g, true, false));
    }
    // Steps follow the sidebar from top to bottom.
    try {
        const driverObj = driverFactory({
            showProgress: true,
            animate: true,
            overlayColor: '#1e1b4b',
            popoverClass: 'qip-tour-popover',
            onDestroyed: () => { if (openedDrawer && typeof window.closeMobileMenu === 'function') window.closeMobileMenu(); },
            steps: [
                { element: '#nav-dashboard',     popover: { title: '📊 Dashboard',           description: 'Your project at a glance — progress score, chart preview, team summary and portfolio readiness.' }},
                { element: '#nav-checklist',     popover: { title: '📋 Define & Measure',     description: 'Start here. Write your problem statement, set a SMART aim, define measures, and complete your evidence & ethics review.' }},
                { element: '#nav-team',          popover: { title: '👥 Team & Leadership',                 description: 'Record team members, their roles and your specific contributions. The EM QIAT asks about team working and your own role.' }},
                { element: '#nav-stakeholders',  popover: { title: '🗣️ Stakeholders',         description: 'Map stakeholders by power and interest. Track engagement strategies.' }},
                { element: '#nav-tools',         popover: { title: '🔧 Diagnosis Tools',      description: 'Fishbone diagram, Driver diagram, and 5-Whys analysis to identify and understand root causes.' }},
                { element: '#nav-surveys',       popover: { title: '📝 Surveys & Feedback',              description: 'Log and analyse patient or staff feedback to support your change package.' }},
                { element: '#nav-data',          popover: { title: '📈 Data & SPC',      description: 'Add data points and track your measure over time. SPC rules are applied automatically to detect improvement signals.' }},
                { element: '#nav-pdsa',          popover: { title: '🔄 PDSA Cycles',          description: 'Log each Plan-Do-Study-Act cycle with predictions, outcomes and learning. Cycles annotate directly on your run chart.' }},
                { element: '#nav-gantt',         popover: { title: '📅 Timeline',          description: 'Set milestones and deadlines. Drag to adjust, export for reports.' }},
                { element: '#nav-supervisor',    popover: { title: '🏆 SLO 11 Sign-off',  description: 'Check SLO11 sign-off criteria. See exactly what evidence is complete and what still needs work.' }},
                { element: '#nav-publish',       popover: { title: '🚀 Publication',     description: 'Make a PowerPoint, a conference abstract, an A3 poster / summary or a copy of your EM QIAT PDF for risr/advance.' }}
            ]
        });
        driverObj.drive();
    } catch (e) {
        console.error("Tour error:", e);
        showToast("Could not start guided tour.", "error");
    }
}

// ==========================================
// BATCH 5-7 HELPER FUNCTIONS
// ==========================================

// PDSA view toggle
window.setPDSAView = function(mode) {
    window.pdsaViewMode = mode;
    renderPDSA(); // (not currently called from the UI)
    // Re-init lucide after re-render
    if (typeof lucide !== 'undefined') setTimeout(() => lucide.createIcons(), 50);
};

// Live word count for plain text fields
window.updateFieldWC = function(el, spanId) {
    const span = document.getElementById(spanId);
    if (!span) return;
    const words = el.value.trim().split(/\s+/).filter(Boolean).length;
    span.textContent = words + 'w';
    // Colour thresholds vary by field
    const isAim = spanId === 'wc-aim';
    const tooShort = isAim ? words < 10 : words < 20;
    const tooLong  = isAim ? words > 80 : words > 250;
    span.className = words === 0 ? 'text-xs text-slate-300'
        : tooShort ? 'text-xs text-amber-500'
        : tooLong  ? 'text-xs text-amber-600 font-medium'
        : 'text-xs text-emerald-600 font-medium';
};

// Define & Measure section accordion toggle
// Jump bar on Define & Measure: open the section if it is folded, then scroll to it.
window.jumpToChecklistSection = function(n) {
    const header = document.getElementById('cs-header-' + n) || document.getElementById('fmea-section');
    if (!header) return;
    const section = header.closest('section') || header;
    const folded = Array.from(section.children).some(ch => ch !== header && ch.style.display === 'none');
    if (folded && document.getElementById('cs-header-' + n)) window.toggleChecklistSection(n);
    if (n === 8 && header.nextElementSibling?.classList.contains('hidden')) header.nextElementSibling.classList.remove('hidden');
    const bar = document.querySelector('.checklist-jump');
    const offset = bar ? bar.getBoundingClientRect().height + 8 : 0;
    const area = document.getElementById('content-area');
    if (area) {
        const top = header.getBoundingClientRect().top - area.getBoundingClientRect().top + area.scrollTop - offset;
        area.scrollTo({ top, behavior: (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth') });
    } else header.scrollIntoView({ behavior: (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'), block: 'start' });
};

// The later sections (evidence, results, learning) are folded while empty, so a
// new project is not ten phone screens long. What the person opens or folds
// themselves is kept while the page redraws.
let _csFolds = { project: null, folded: {} };
function csFolds() {
    if (_csFolds.project !== state.currentProjectId) _csFolds = { project: state.currentProjectId, folded: {} };
    return _csFolds.folded;
}
function applyChecklistFolds(d, c) {
    const empty = {
        5: !(c.lit_review || (d.referencesList || []).length),
        6: !c.results_analysis && primaryChartData(d).length < QI.BASELINE_MIN,
        7: !(c.learning_points || c.sustainability || Object.values(c.spreadPlan || {}).some(Boolean))
    };
    const folds = csFolds();
    for (let n = 1; n <= 7; n++) if (folds[n] ?? (empty[n] && !state.isReadOnly)) foldChecklistSection(n);
}
window.toggleChecklistSection = function(n) {
    foldChecklistSection(n);
    const header = document.getElementById('cs-header-' + n);
    const section = header?.closest('section');
    if (section) csFolds()[n] = Array.from(section.children).some(ch => ch !== header && ch.style.display === 'none');
};
function foldChecklistSection(n) {
    const header = document.getElementById('cs-header-' + n);
    const icon = document.getElementById('cs-chevron-' + n);
    if (!header) return;
    const section = header.closest('section');
    if (!section) return;
    // Toggle all direct children except the header itself
    let anyHidden = false;
    Array.from(section.children).forEach(child => {
        if (child !== header) {
            const hidden = child.style.display === 'none';
            child.style.display = hidden ? '' : 'none';
            if (hidden) anyHidden = true;
        }
    });
    header.querySelector('.fold-btn')?.setAttribute('aria-expanded', String(!Array.from(section.children).some(c => c !== header && c.style.display === 'none')));
    // Update chevron direction
    if (icon) {
        const collapsed = Array.from(section.children).some(c => c !== header && c.style.display === 'none');
        icon.setAttribute('data-lucide', collapsed ? 'chevron-right' : 'chevron-down');
        if (typeof lucide !== 'undefined') lucide.createIcons({ nodes: [icon] });
    }
};

// PDSA card collapse toggle
window.togglePDSACard = function(i) {
    const body = document.getElementById('pdsa-body-' + i);
    const chevronEl = document.querySelector('#pdsa-card-' + i + ' [data-lucide="chevron-up"], #pdsa-card-' + i + ' [data-lucide="chevron-down"]');
    if (!body) return;
    const isHidden = body.style.display === 'none';
    body.style.display = isHidden ? 'block' : 'none';
    if (chevronEl) {
        chevronEl.setAttribute('data-lucide', isHidden ? 'chevron-up' : 'chevron-down');
        if (typeof lucide !== 'undefined') lucide.createIcons({ nodes: [chevronEl] });
    }
};

// PDSA word count live update
window.updatePDSAWC = function(textarea, spanId) {
    const span = document.getElementById(spanId);
    if (!span) return;
    const n = (textarea.value || '').split(/\s+/).filter(w => w.length > 0).length;
    span.textContent = n + 'w';
    span.className = 'text-xs ' + (n === 0 ? 'text-slate-300' : n < 50 ? 'text-slate-400' : n > 300 ? 'text-amber-600 font-medium' : 'text-emerald-500');
};

// Apply PDSA template
window.applyPDSATemplate = function(id) {
    const templates = {
        education: {
            title: 'Staff education session',
            plan: 'We will deliver a 15-minute education session to all shift staff during handover. We predict that knowledge scores will improve by ≥20% in a post-session quiz.'
        },
        audit: {
            title: 'Audit and feedback cycle',
            plan: 'We will conduct a retrospective audit of the last 20 cases against the target standard and present results at the next team meeting. We predict that making performance visible will motivate behaviour change.'
        },
        checklist: {
            title: 'Introduce process checklist',
            plan: 'We will introduce a point-of-care checklist at [step in process] for a 2-week trial. We predict this will reduce omission errors and improve compliance with the target process step.'
        },
        reminder: {
            title: 'Visual reminder at point of care',
            plan: 'We will place a visual prompt (poster/sticker/laminated card) at [location]. We predict this will serve as a point-of-care cue and improve adherence without requiring additional training.'
        },
        protocol: {
            title: 'Update local protocol or SOP',
            plan: 'We will draft a revised local SOP and circulate for approval. We predict that formalising the process will sustain improvement beyond individual behaviour change.'
        }
    };
    const t = templates[id];
    if (!t) return;
    const titleEl = document.getElementById('pdsa-title');
    const planEl = document.getElementById('pdsa-plan');
    if (titleEl && !titleEl.value) titleEl.value = t.title;
    if (planEl && !planEl.value) planEl.value = t.plan;
};

// Fill-in-the-blanks interpretation of the current run chart
window.insertInterpretationTemplate = function (kind) {
    const box = document.getElementById('results-text');
    const d = state.projectData;
    if (!box || !d) return;
    const sig = window.lastRunChartSignals;
    const pts = primaryChartData(d).slice().sort((a, b) => new Date(a.date) - new Date(b.date));
    const n = pts.length;
    const first = n ? formatUkDate(pts[0].date) : '[start date]';
    const last = n ? formatUkDate(pts[n - 1].date) : '[end date]';
    const med = sig && sig.median !== null && sig.median !== undefined ? withUnit(sig.median, sig.unit) : '[median]';
    const base = sig && sig.baseline ? sig.baseline.count : window.baselinePointCount();
    const pdsa = Array.isArray(d.pdsa) ? d.pdsa : [];
    const cycleNames = pdsa.map((p, i) => p.title || `PDSA ${i + 1}`);
    let text = '';
    if (kind === 'none') {
        text = `Between ${first} and ${last} we collected ${n} weekly points${base ? ` (${base} baseline)` : ''}. The baseline median was ${med}. There is no shift (${QI.RUN_SHIFT} or more consecutive points on one side of the median) and no trend (${QI.RUN_TREND} or more rising or falling), so the variation so far looks random around the median: ${pdsa.length ? `the changes tested (${cycleNames.join(', ')}) have not yet produced a measurable improvement` : 'no change has been tested yet'}. This is a result, not a failure: [what we think explains it, e.g. the change only reached one shift] and the next cycle will [what changes next].`;
    } else if (kind === 'shift') {
        text = `Between ${first} and ${last} we collected ${n} weekly points, with a baseline median of ${med} from ${base} points. From [date of the first point in the run] there is a shift: ${QI.RUN_SHIFT} or more consecutive points [above/below] the median, which lines up with [${cycleNames[cycleNames.length - 1] || 'PDSA cycle'}] starting on [date]. The new level is about [new value]. We are [confident/cautious] this is a real change because [reason, e.g. it has held for N weeks across all shifts]. The balancing measure ([balancing measure]) [did/did not] worsen.`;
    } else if (kind === 'trend') {
        text = `Between ${first} and ${last} we collected ${n} weekly points, with a baseline median of ${med}. From [date] the points [rise/fall] for ${QI.RUN_TREND} or more weeks in a row, a trend, which coincides with [${cycleNames[cycleNames.length - 1] || 'the change'}]. A trend suggests a gradual change rather than a step: [why that fits, e.g. staff were trained in batches]. We will know it is sustained when [what would convince us, e.g. the points settle at a new level for 8 weeks].`;
    } else if (kind === 'unusual') {
        text = `Between ${first} and ${last} we collected ${n} weekly points, with a baseline median of ${med}. The point on [date] (value [value]) is far from the others. We checked the data entry and it was [correct/an error, now fixed]. The likely special cause was [e.g. a bank holiday weekend, a department move, an outbreak]. Apart from that point the variation looks random around the median.`;
    }
    if (!text) return;
    const existing = box.value.trim();
    box.value = existing ? existing + '\n\n' + text : text;
    box.dispatchEvent(new Event('change'));
    box.focus();
    showToast('Template inserted. Replace everything in square brackets.', 'info');
};

window.saveDataPlanField = function (key, value) {
    if (!state.projectData || state.isReadOnly) return;
    if (!state.projectData.dataPlan || typeof state.projectData.dataPlan !== 'object') state.projectData.dataPlan = {};
    state.projectData.dataPlan[key] = value;
    if (window.saveData) window.saveData();
};

window.setOutcomeKind = function (kind) {
    if (!state.projectData || state.isReadOnly) return;
    const c = state.projectData.checklist || (state.projectData.checklist = {});
    c.outcomeKind = kind;
    const current = String(c.operational_definition || '').trim();
    const isTemplate = !current || Object.values(OP_DEF_TEMPLATES).includes(current);
    if (kind && isTemplate) {
        c.operational_definition = OP_DEF_TEMPLATES[kind];
        const el = document.getElementById('check-opdef'); if (el) el.value = c.operational_definition;
        const el2 = document.getElementById('operational-definition'); if (el2) el2.value = c.operational_definition;
    } else if (kind && !isTemplate) {
        showToast('Your operational definition was kept. Clear it to get the template.', 'info');
    }
    if (window.saveData) window.saveData();
};

// Rotation end date save (dashboard)
window.saveRotationEnd = function (val) {
    if (!state.projectData || state.isReadOnly) return;
    if (!state.projectData.meta) state.projectData.meta = {};
    state.projectData.meta.rotationEnd = val || '';
    if (window.saveData) window.saveData();
};

// ARCP date save
window.saveARCPDate = function(val) {
    // `state` is this module's import — there is no window.state, which is why
    // the date previously never saved.
    if (!state.projectData || state.isReadOnly) return;
    if (!state.projectData.meta) state.projectData.meta = {};
    state.projectData.meta.arcpDate = val || '';
    if (window.saveData) window.saveData();
    renderARCPCountdown();
};

// Abstract word count live update
window.onAbstractInput = function(textarea) {
    const n = (textarea.value || '').split(/\s+/).filter(w => w.length > 0).length;
    const limit = 250;
    const wcEl = document.getElementById('abstract-word-count');
    const badgeEl = document.getElementById('abstract-limit-badge');
    if (wcEl) {
        wcEl.textContent = n;
        wcEl.className = n > limit ? 'text-red-500 font-bold' : 'text-emerald-500 font-bold';
    }
    if (badgeEl) {
        badgeEl.innerHTML = n > limit
            ? '<span class="text-xs text-red-500">⚠️ Over limit — please edit</span>'
            : '<span class="text-xs text-emerald-500">✓ Within limit</span>';
    }
};

// ==========================================
// NEW: Abstract section input handler (structured 4-part abstract)
// ==========================================
window.onAbstractSectionInput = function(field, sectionId, value) {
    if (!state.projectData || state.isReadOnly) return;
    if (!state.projectData.checklist) state.projectData.checklist = {};
    state.projectData.checklist[field] = value;
    // Update per-section word count
    const wcSpan = document.getElementById('wc-' + sectionId);
    if (wcSpan) {
        const n = value.split(/\s+/).filter(w => w.length > 0).length;
        wcSpan.textContent = n + 'w';
        wcSpan.className = 'text-xs font-mono ' + (n > 80 ? 'text-amber-600' : 'text-slate-400');
    }
    // Recalculate from what is on screen, including parts still showing a draft
    const all = ABSTRACT_IDS.map(id => document.getElementById(id)?.value || '');
    const total = all.reduce((sum, t) => sum + wc(t), 0);
    document.getElementById('abstract-draft-note')?.classList.toggle('hidden', !all.join('').includes('['));
    const limit = 250;
    const wcEl = document.getElementById('abstract-word-count');
    const badgeEl = document.getElementById('abstract-limit-badge');
    if (wcEl) { wcEl.textContent = total; wcEl.className = total > limit ? 'text-red-500 font-bold' : 'text-emerald-500 font-bold'; }
    if (badgeEl) badgeEl.innerHTML = total > limit ? '<span class="text-xs text-red-500">⚠️ Over limit</span>' : '<span class="text-xs text-emerald-500">✓ Within limit</span>';
    if (window.saveData) window.saveData();
};

// ==========================================
// NEW: HRA field save
// ==========================================
window.saveHRAField = function(questionKey, value) {
    if (!state.projectData || state.isReadOnly) return;
    if (!state.projectData.checklist) state.projectData.checklist = {};
    if (!state.projectData.checklist.hraChecklist) state.projectData.checklist.hraChecklist = {};
    state.projectData.checklist.hraChecklist[questionKey] = value;
    if (window.saveData) window.saveData();
    // Re-render checklist to show verdict
    renderChecklist();
};

// ==========================================
// NEW: Reference list management
// ==========================================
window.addReference = function() {
    if (!state.projectData || state.isReadOnly) return;
    if (!state.projectData.checklist) state.projectData.checklist = {};
    if (!Array.isArray(state.projectData.checklist.referencesList)) state.projectData.checklist.referencesList = [];
    state.projectData.checklist.referencesList.push({ authors: '', year: '', title: '', keyFinding: '' });
    if (window.saveData) window.saveData();
    renderChecklist();
    showToast('Reference added', 'success');
};

window.updateReference = function(idx, field, value) {
    if (!state.projectData || state.isReadOnly) return;
    const list = state.projectData.checklist?.referencesList;
    if (!list || !list[idx]) return;
    list[idx][field] = value;
    if (window.saveData) window.saveData();
};

window.deleteReference = function(idx) {
    if (!state.projectData || state.isReadOnly) return;
    const list = state.projectData.checklist?.referencesList;
    if (!list) return;
    window.showConfirmDialog(`Remove this reference?\n\n${list[idx]?.title || 'Untitled'}`, () => {
        list.splice(idx, 1);
        if (window.saveData) window.saveData();
        renderChecklist();
        showToast('Reference removed', 'info');
    }, 'Remove', 'Remove reference');
};

// ==========================================
// NEW: See Example modal
// ==========================================
window.showExample = function(section) {
    // Built from the demo project, so the examples always match it.
    const c = getDemoData().checklist;
    const box = (label, text) => `<div><strong class="block text-xs text-slate-500 uppercase mb-1">${label}</strong>
                <p class="text-sm text-slate-700 bg-blue-50 p-3 rounded whitespace-pre-line">${escapeHtml(text)}</p></div>`;
    const demo = getDemoData();
    const list = (arr) => `<ul class="list-disc pl-5 text-sm text-slate-700 space-y-0.5">${(arr || []).map(x => `<li>${escapeHtml(typeof x === 'string' ? x : (x && x.text) || '')}</li>`).join('')}</ul>`;
    const examples = {
        driver: {
            title: 'Driver Diagram — Example (Sepsis Project)',
            content: `<div class="space-y-3">
                <p class="text-xs text-slate-500">Read it left to right: the aim, the handful of things that must be true for the aim to be met (primary drivers), the more specific factors under each (secondary drivers), and the change ideas you could test against them.</p>
                ${box('Aim', demo.checklist.aim)}
                <div><strong class="block text-xs text-slate-500 uppercase mb-1">Primary drivers</strong>${list(demo.drivers.primary)}</div>
                <div><strong class="block text-xs text-slate-500 uppercase mb-1">Secondary drivers</strong>${list(demo.drivers.secondary)}</div>
                <div><strong class="block text-xs text-slate-500 uppercase mb-1">Change ideas</strong>${list(demo.drivers.changes)}</div>
            </div>`
        },
        fishbone: {
            title: 'Fishbone (cause and effect) — Example (Sepsis Project)',
            content: `<div class="space-y-3">
                <p class="text-xs text-slate-500">The problem goes in the head; each bone is a category of cause. It is a brainstorming tool for the team, not a diagram to be complete. The causes you can do something about become drivers and change ideas.</p>
                ${box('Problem (the fish head)', demo.fishbone.problem)}
                ${(demo.fishbone.categories || []).map(cat => `<div><strong class="block text-xs text-slate-500 uppercase mb-1">${escapeHtml(cat.text)}</strong>${list(cat.causes)}</div>`).join('')}
            </div>`
        },
        process: {
            title: 'Process Map — Example (Sepsis Project)',
            content: `<div class="space-y-3">
                <p class="text-xs text-slate-500">Walk the patient's journey step by step as it actually happens, not as the policy says. Delays, hand-offs and "wait for" steps are where change ideas live.</p>
                <ol class="list-decimal pl-5 text-sm text-slate-700 space-y-0.5">${(demo.process || []).map(s => `<li>${escapeHtml(s)}</li>`).join('')}</ol>
            </div>`
        },
        fivewhys: {
            title: '5 Whys — Example (Sepsis Project)',
            content: `<div class="space-y-3">
                <p class="text-xs text-slate-500">Start with the problem and ask "why?" until you reach something you can change. Five is a guide, not a rule; stop when the answer is a system, not a person.</p>
                ${box('Problem', demo.fivewhys.problem)}
                ${[1, 2, 3, 4, 5].map(i => box('Why ' + i, demo.fivewhys['why' + i])).join('')}
                ${box('Root cause', demo.fivewhys.rootCause)}
            </div>`
        },
        problem: {
            title: 'Problem Definition — Example (Sepsis Project)',
            content: `<div class="space-y-4">
                ${box('Problem Statement', c.problem_desc)}
                ${box('Department Context', c.problem_context)}
                ${box('Baseline Evidence', c.problem_evidence)}
            </div>`
        },
        aim: {
            title: 'SMART Aim — Example (Sepsis Project)',
            content: `<div class="space-y-3">
                <div class="bg-amber-50 p-4 rounded-xl border border-amber-200">
                    <strong class="block text-xs text-amber-600 uppercase mb-1">SMART Aim Statement</strong>
                    <p class="text-sm font-medium text-slate-800">"${escapeHtml(c.aim)}"</p>
                </div>
                <div class="grid grid-cols-2 gap-2 text-xs">
                    <div class="bg-slate-50 p-2 rounded"><strong>Specific:</strong> adults with red-flag sepsis; IV antibiotics within 60 minutes of triage</div>
                    <div class="bg-slate-50 p-2 rounded"><strong>Measurable:</strong> weekly % from the EPR (median 42% → 90%)</div>
                    <div class="bg-slate-50 p-2 rounded"><strong>Achievable:</strong> agreed with the team after the baseline review showed fixable causes</div>
                    <div class="bg-slate-50 p-2 rounded"><strong>Relevant:</strong> national guidance (NICE NG253) recommends IV antibiotics within one hour for adults at high risk</div>
                    <div class="bg-slate-50 p-2 rounded col-span-2"><strong>Time-bound:</strong> by 31 May 2026 (about 12 months)</div>
                </div>
            </div>`
        },
        measures: {
            title: 'Family of Measures — Example (Sepsis Project)',
            content: `<div class="space-y-3">
                <div class="flex gap-2 items-start"><span class="flex-shrink-0 w-4 h-4 rounded-full bg-emerald-500 mt-0.5"></span><div><strong class="text-xs">Outcome Measure:</strong><p class="text-sm text-slate-600">${escapeHtml(c.outcome_measure)}</p></div></div>
                <div class="flex gap-2 items-start"><span class="flex-shrink-0 w-4 h-4 rounded-full bg-blue-500 mt-0.5"></span><div><strong class="text-xs">Process Measure:</strong><p class="text-sm text-slate-600">${escapeHtml(c.process_measure)}</p></div></div>
                <div class="flex gap-2 items-start"><span class="flex-shrink-0 w-4 h-4 rounded-full bg-amber-500 mt-0.5"></span><div><strong class="text-xs">Balancing Measure:</strong><p class="text-sm text-slate-600">${escapeHtml(c.balance_measure)}</p></div></div>
                ${box('Operational definition', c.operational_definition)}
            </div>`
        }
    };

    const ex = examples[section];
    if (!ex) return;

    // Create modal
    const existing = document.getElementById('example-modal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'example-modal';
    modal.className = 'fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4';
    modal.innerHTML = `
        <div class="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[80vh] overflow-hidden flex flex-col">
            <div class="bg-indigo-50 border-b border-indigo-200 p-5 flex justify-between items-start">
                <div>
                    <h3 class="font-bold text-slate-800">${escapeHtml(ex.title)}</h3>
                    <p class="text-xs text-slate-500 mt-0.5">From the fictional demo sepsis project — for illustration only</p>
                </div>
                <button type="button" aria-label="Close" onclick="document.getElementById('example-modal').remove()" class="text-slate-400 hover:text-slate-700 p-1 rounded hover:bg-slate-100">
                    <i data-lucide="x" class="w-5 h-5"></i>
                </button>
            </div>
            <div class="overflow-y-auto p-6 flex-1">${ex.content}</div>
            <div class="border-t border-slate-200 p-4 flex justify-end">
                <button onclick="document.getElementById('example-modal').remove()" class="bg-rcem-purple text-white px-4 py-2 rounded-lg text-sm font-medium">Close</button>
            </div>
        </div>
    `;
    modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
    document.body.appendChild(modal);
    if (typeof lucide !== 'undefined') lucide.createIcons();
};

// ─── AI Review Centre renderer ────────────────────────────────────────────────
export function renderAIReview() {
    const hasKey = !!(state.aiKey || safeStorage.get('rcem_qip_ai_key'));
    const noKeyEl = document.getElementById('aireview-nokey');
    const runPanel = document.getElementById('aireview-run-panel');
    const quickEl  = document.getElementById('aireview-quick');
    if (noKeyEl)  noKeyEl.classList.toggle('hidden', hasKey);
    if (runPanel) runPanel.classList.toggle('opacity-50', !hasKey);
    if (quickEl)  quickEl.classList.toggle('opacity-50', !hasKey);
}
