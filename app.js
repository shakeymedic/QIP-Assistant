import { auth, db, getFirebaseStatus } from "./config.js";
import { signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, onAuthStateChanged, sendPasswordResetEmail, GoogleAuthProvider, signInWithPopup, sendEmailVerification, updateProfile } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-auth.js";
import { doc, setDoc, getDocs, collection, collectionGroup, onSnapshot, addDoc, deleteDoc, getDoc, arrayUnion, query, where, deleteField, FieldPath, runTransaction, terminate, clearIndexedDbPersistence, waitForPendingWrites } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import { state, emptyProject, getDemoData, getDemoCohort, safeStorage } from "./state.js";
import { escapeHtml, jsArg, updateOnlineStatus, showToast, showInputModal, showConfirmDialog, exportFileName } from "./utils.js";
window.showToast = showToast; // expose for non-module files (e.g. patient-tracker.js)
import { callAI } from "./ai.js";

import { 
    renderChart, deleteDataPoint, addDataPoint, importCSV, downloadCSVTemplate, 
    zoomIn, zoomOut, resetZoom, resetProcess, 
    setToolMode, setChartMode, updateChartEducation, renderTools, toolMode,
    openChartSettings, saveChartSettings, copyChartImage, renderFullViewChart,
    toggleToolHelp,
    downloadChartPNG, exportGanttPNG, exportGanttPDF,
    exportDiagramPNG, exportDiagramSVG, exportStakeholderPNG
} from "./charts.js";

import * as R from "./renderers.js";
import { exportPPTX, printPoster, printPosterOnly } from "./export.js";
import { startOnboarding } from "./onboarding.js";
import { exportToKaizen } from "./kaizen-export.js";
import { exportToA3 } from "./a3-export.js";
import { renderSupervisorDashboard, renderSupervisorOverview, renderSignOffSupervisors } from "./supervisor.js";
import { getQIPLeadProjects, addQIPLeadToProject, removeQIPLeadFromProject, renderQIPLeadPanel, renderQIPLeadDashboard } from "./qip-lead.js";
import { logRoleAuditEvent, logProjectAccessEvent } from "./audit-log.js";
import { REQUEST_ROLES, ROLE_NAMES, openRoleRequestForm, getMyRoleRequest, withdrawRoleRequest, fetchRoleRequests, decideRoleRequest, requestDetailsHTML } from "./role-requests.js";
import "./hints.js";
import { QI } from "./qi-constants.js";
import "./modal-a11y.js";
import { mergeChanges } from "./merge.js";
import { changedSinceSignOff, signerWasApproved } from "./signoff-trust.js";
import "./account-deletion.js"; // "Delete my account" in Settings
import { showPageBanner } from "./page-banners.js";
import { nextStep } from "./next-step.js";
import "./raci.js"; // RACI chart on Team & Leadership
import "./step-helpers.js"; // one-tap starters: timeline draft, survey templates, team roles, stakeholders, actions
import { impossibleValueMessage, unusualPointMessage, readMeasureValue, clearEntryForms } from "./data-entry.js";
import { SUPERVISOR_INVITES, LEAD_INVITES, readInvites, writeInvite, deleteInvite, stillListed, syncProjectInvites } from "./invites.js";

import { renderSurveys, addSurvey, deleteSurvey, importSurveyCSV, updateSurveySummary, updateSurveyTitle, aiAnalyseSurvey } from "./surveys.js";
import { renderLearn } from "./learn.js";
import { computeReadiness, allMeasurePoints, lastActivityDate, todayLocalIso, normaliseDateInput, parseNumericInput, formatUkDate, chooseBaseline, median, runChartSignals, reviewRequest, isoAfter } from "./project-metrics.js";
import "./measures.js"; // multi-measure management (self-registers window.addMeasure etc.)
import "./export-center.js"; // unified Export Center (self-registers window.openExportCenter etc.)

// ─── Master Admin ───────────────────────────────────────────────────────
// Master admin accounts. Keep in step with isMasterAdmin() in firestore.rules.
const ADMIN_EMAILS = ['emevidence999@gmail.com', 'jaketurner2503@gmail.com'];

// ─── Project data migration ───────────────────────────────────────────────────
function migrateProjectData(d) {
    if (!d) return;
    // Charter and action-plan fields were added after early projects existed.
    // Keep migration additive so users' existing project data is untouched.
    if (!d.charter || typeof d.charter !== 'object') d.charter = {};
    const charterDefaults = {
        preparedBy: '', date: '', execSponsor: '', aim: '', rationale: '', keyAreaOfFocus: '',
        startDate: '', endDate: '', objectives: '', scopeIn: '', scopeOut: '', benefits: [], costs: [],
        milestones: [
            { phase: 'Start Out', targetDate: '' },
            { phase: 'Define & Scope', targetDate: '' },
            { phase: 'Measure & Understand', targetDate: '' },
            { phase: 'Design & Plan', targetDate: '' },
            { phase: 'Pilot & Implement', targetDate: '' },
            { phase: 'Sustain & Share', targetDate: '' }
        ],
        team: [], additionalResources: '', lineManagerName: '', lineManagerSignatureDate: ''
    };
    Object.keys(charterDefaults).forEach(key => {
        if (d.charter[key] === undefined || d.charter[key] === null) d.charter[key] = charterDefaults[key];
    });
    if (!Array.isArray(d.charter.benefits)) d.charter.benefits = [];
    if (!Array.isArray(d.charter.costs)) d.charter.costs = [];
    if (!Array.isArray(d.charter.team)) d.charter.team = [];
    if (!Array.isArray(d.charter.milestones) || d.charter.milestones.length !== 6) {
        d.charter.milestones = charterDefaults.milestones;
    }
    // The charter used to hold its own copies of the aim, the team and the
    // milestone dates. It now reads them from Define & Measure, Team &
    // Leadership and the Timeline, so carry over anything that only ever
    // existed in the charter (once; the flags stop a deleted item coming back).
    if (!d.checklist || typeof d.checklist !== 'object') d.checklist = {};
    if (!d.charter.aimMigrated) {
        if (!d.checklist.aim && d.charter.aim) d.checklist.aim = d.charter.aim;
        d.charter.aimMigrated = true;
    }
    if (!Array.isArray(d.teamMembers)) d.teamMembers = [];
    if (!d.dataPlan || typeof d.dataPlan !== 'object') d.dataPlan = { source: '', collector: '', cadence: '', sample: '', start: '' };
    if (!d.charter.teamMigrated) {
        // Charter rows not already on the QI Team (by name) are added to it
        const known = new Set(d.teamMembers.map(m => String(m?.name || '').trim().toLowerCase()).filter(Boolean));
        d.charter.team.filter(m => m && (m.name || m.role) && !known.has(String(m.name || '').trim().toLowerCase())).forEach((m, i) => {
            d.teamMembers.push({
                id: `charter-team-${i}`, name: m.name || '', role: m.role || '', grade: '',
                responsibilities: m.timeCommitment ? `Time commitment: ${m.timeCommitment}` : '',
                initials: (m.name || '').split(' ').map(w => w[0] || '').join('').substring(0, 3).toUpperCase()
            });
        });
        d.charter.teamMigrated = true;
    }
    if (!Array.isArray(d.gantt)) d.gantt = [];
    if (!d.charter.milestonesMigrated) {
        d.charter.milestones.forEach((ms, i) => {
            if (!ms || !ms.targetDate || !ms.phase) return;
            if (d.gantt.some(t => t && t.name === ms.phase)) return;
            d.gantt.push({ id: `charter-milestone-${i}`, name: ms.phase, start: ms.targetDate, end: ms.targetDate, type: 'plan', owner: '', milestone: true, dependency: '' });
        });
        d.charter.milestonesMigrated = true;
    }
    if (!Array.isArray(d.actionPlan)) d.actionPlan = [];
    // Ensure changeIdeas exists
    if (!Array.isArray(d.changeIdeas)) d.changeIdeas = [];
    // One-time migration: move any flat d.pdsa cycles into a default change idea
    if (Array.isArray(d.pdsa) && d.pdsa.length > 0 && d.changeIdeas.length === 0) {
        d.changeIdeas = [{
            id: 'ci-legacy',
            title: String(d.pdsa[0]?.title || '').replace(/^\s*(pdsa|cycle)\s*\d+\s*[:.-]?\s*/i, '').trim() || 'First change tested',
            description: '',
            driverLink: '',
            status: 'active',
            pdsaCycles: JSON.parse(JSON.stringify(d.pdsa))
        }];
        // d.pdsa kept intact so charts/export keep working
    }

    // ─── Multi-measure migration ───────────────────────────────────────────
    // Older projects (and legacy Firestore documents) only have a single
    // flat d.chartData / d.chartSettings. Wrap that into measures[0] so the
    // app can support tracking several independent measures at once.
    if (!Array.isArray(d.measures) || d.measures.length === 0) {
        d.measures = [{
            id: 'measure_default',
            name: defaultMeasureName(d.checklist && d.checklist.outcome_measure),
            unit: '',
            role: 'outcome',
            chartData: Array.isArray(d.chartData) ? d.chartData : [],
            chartSettings: (d.chartSettings && typeof d.chartSettings === 'object') ? d.chartSettings : {
                mode: 'run', showMedian: true, showMean: false, ucl: null, lcl: null,
                title: '', yAxisLabel: '', showAnnotations: true
            }
        }];
        d.activeMeasureId = 'measure_default';
    }
    // Keep d.chartData / d.chartSettings as live references to the active
    // measure so all existing chart/QIAT/report code keeps working unmodified.
    // The tab open on this device wins over whatever another device last had
    // open (activeMeasureId is no longer saved; older projects still hold one).
    try {
        const mine = state.currentProjectId ? localStorage.getItem('qip_active_measure_' + state.currentProjectId) : null;
        if (mine && d.measures.find(m => m.id === mine)) d.activeMeasureId = mine;
    } catch (e) { /* private mode */ }
    if (!d.activeMeasureId || !d.measures.find(m => m.id === d.activeMeasureId)) {
        d.activeMeasureId = d.measures[0].id;
    }
    const activeMeasure = d.measures.find(m => m.id === d.activeMeasureId) || d.measures[0];
    if (!Array.isArray(activeMeasure.chartData)) activeMeasure.chartData = [];
    if (!activeMeasure.chartSettings || typeof activeMeasure.chartSettings !== 'object') {
        activeMeasure.chartSettings = { mode: 'run', showMedian: true, showMean: false, ucl: null, lcl: null, title: '', yAxisLabel: '', showAnnotations: true };
    }
    d.chartData = activeMeasure.chartData;
    d.chartSettings = activeMeasure.chartSettings;

    // ─── EM QIAT (2025 Update) form migration ──────────────────────────────
    // Replaces the old invented "trainee level + 3 generic capabilities"
    // supervisor checklist with fields that mirror the real RCEM EM QIAT form
    // field-for-field. Stored under d.emqiatForm — deliberately a DIFFERENT
    // key from d.emqiat (the older, separate "EM QIAT Journal" modal below,
    // window.showEMQIATModal) so the two never collide on the same object.
    // Additive only — never overwrites data already there.
    if (!d.emqiatForm || typeof d.emqiatForm !== 'object') d.emqiatForm = {};
    const emqiatFormDefaults = {
        dateOccurred: '', endDate: '', description: '',
        stageOfTraining: '', placement: '', dateOfCompletion: '',
        pdp: '', qiEducationInvolvement: '', qiEducationLearning: '',
        involvedInProject: '', role: '', teamStakeholders: '', sharingResults: '',
        reflections: '', nextYearPdp: '', endOfTrainingJourney: ''
    };
    Object.keys(emqiatFormDefaults).forEach(key => {
        if (d.emqiatForm[key] === undefined || d.emqiatForm[key] === null) d.emqiatForm[key] = emqiatFormDefaults[key];
    });
    if (!d.emqiatForm.overview || typeof d.emqiatForm.overview !== 'object') d.emqiatForm.overview = {};
    ['background', 'aim', 'understandingProblem', 'measures', 'interventions', 'results', 'nextSteps'].forEach(key => {
        if (d.emqiatForm.overview[key] === undefined || d.emqiatForm.overview[key] === null) d.emqiatForm.overview[key] = '';
    });
    if (!d.emqiatForm.qiJourney || typeof d.emqiatForm.qiJourney !== 'object') d.emqiatForm.qiJourney = {};
    ['creatingConditions', 'understandingSystems', 'developingAims', 'testingChanges', 'implement', 'spread', 'leadershipTeams', 'projectManagementCommunication', 'measurement'].forEach(key => {
        if (d.emqiatForm.qiJourney[key] === undefined || d.emqiatForm.qiJourney[key] === null) d.emqiatForm.qiJourney[key] = false;
    });

    // Assessment: drop the old traineeLevel/capabilitiesMet fields (superseded
    // by d.emqiatForm.stageOfTraining and d.emqiatForm.qiJourney above) and add the
    // identity-binding fields for sign-off.
    if (!d.assessment || typeof d.assessment !== 'object') d.assessment = {};
    const assessmentDefaults = {
        supervisorComments: '', signedOff: false, signedOffBy: '', signedOffByUid: '',
        signedOffByEmail: '', signedOffGmc: '', signedOffDate: '',
        lastSupervisorActivityAt: '', traineeSeenAt: ''
    };
    Object.keys(assessmentDefaults).forEach(key => {
        if (d.assessment[key] === undefined || d.assessment[key] === null) d.assessment[key] = assessmentDefaults[key];
    });
    delete d.assessment.traineeLevel;
    delete d.assessment.capabilitiesMet;
}

// Short tab-friendly measure name from a free-text outcome measure, e.g.
// "PRIMARY OUTCOME 1 — 'Time to Kit' (seconds):\nMethod: ..." -> "'Time to Kit' (seconds)".
function defaultMeasureName(outcomeMeasure) {
    let s = String(outcomeMeasure || '').split('\n')[0].trim();
    s = s.replace(/^(primary|secondary)?\s*outcome(\s+measure)?\s*\d*\s*[—–:-]\s*/i, '');
    if (s.includes(':')) s = s.split(':')[0].trim();
    if (s.length > 48) s = s.slice(0, 48).replace(/\s+\S*$/, '') + '…';
    return s || 'Primary Outcome Measure';
}

// Fills in every field the views expect, whichever way a project was opened
// (own project, QIP Lead view, Supervisor view), so older or sparse projects
// never crash a tab.
function normaliseProjectData(d) {
    if (!d) return d;
    if (!d.meta || typeof d.meta !== 'object') d.meta = { title: 'Untitled QIP' };
    if (!d.checklist) d.checklist = {};
    if (!d.drivers) d.drivers = { primary: [], secondary: [], changes: [] };
    ['primary', 'secondary', 'changes'].forEach(k => { if (!Array.isArray(d.drivers[k])) d.drivers[k] = []; });
    if (!d.fishbone) d.fishbone = JSON.parse(JSON.stringify(emptyProject.fishbone));
    if (!d.pdsa) d.pdsa = [];
    if (!d.chartData) d.chartData = [];
    if (!d.stakeholders) d.stakeholders = [];
    if (!d.gantt) d.gantt = [];
    if (!d.teamMembers) d.teamMembers = [];
    if (!d.chartSettings) d.chartSettings = {};
    if (!d.process) d.process = ["Start", "End"];
    if (!d.leadershipLogs) d.leadershipLogs = [];
    if (!d.patientFeedback) d.patientFeedback = [];
    if (!d.surveys) d.surveys = [];
    // FMEA scores are whole numbers 1-5. The database does not check a project's
    // shape, so anything else (text from a hand-made write or an edited backup)
    // is put right here, before any view draws it.
    if (Array.isArray(d.fmea)) {
        d.fmea.forEach(row => {
            if (!row || typeof row !== 'object') return;
            ['likelihood', 'severity', 'detectability'].forEach(k => {
                if (row[k] !== undefined) row[k] = Math.min(5, Math.max(1, parseInt(row[k], 10) || 1));
            });
        });
    }
    migrateProjectData(d);
    return d;
}

// Changed since sign-off? Worked out on a normalised copy, the same form the
// supervisor fingerprinted when signing (see signoff-trust.js).
function signOffChangedFor(d) {
    if (!d || !d.assessment || !d.assessment.signedOff || !d.assessment.signedOffContent) return null;
    try { return changedSinceSignOff(normaliseProjectData(JSON.parse(JSON.stringify(d)))); } catch (e) { return null; }
}

// Summary figures shown on QIP Lead / Supervisor cards. Uses the same
// readiness scoring as the trainee's own dashboard so the numbers agree.
function summariseProject(d) {
    d = d || {};
    const readiness = computeReadiness(d);
    const last = lastActivityDate(d);
    const asked = reviewRequest(d);
    return {
        _progress: readiness.percent,
        _readinessMet: readiness.metCount,
        _readinessTotal: readiness.total,
        _dataPoints: allMeasurePoints(d).length,
        _pdsaCount: (d.pdsa || []).length,
        _teamCount: (d.teamMembers || []).length,
        _stage: d.meta?.trainingStage || '',
        _lastActivity: last ? last.toISOString() : '',
        _signedOff: !!d.assessment?.signedOff,
        _signedOffBy: d.assessment?.signedOffBy || '',
        _signedOffDate: d.assessment?.signedOffDate || '',
        _signedOffByEmail: d.assessment?.signedOff ? (d.assessment.signedOffByEmail || '') : '',
        _signOffApproved: signerWasApproved(d.assessment),
        _signOffChanged: signOffChangedFor(d),
        _reviewAskedAt: asked && asked.waiting ? asked.at : '',
        _reviewNote: asked && asked.waiting ? asked.note : ''
    };
}

async function fetchProjectDoc(ownerUid, projectId) {
    if (!db || !ownerUid || !projectId) return null;
    try {
        const snap = await getDoc(doc(db, `users/${ownerUid}/projects`, projectId));
        return snap.exists() ? snap.data() : null;
    } catch (e) {
        console.warn('[Project] fresh fetch failed, using cached copy:', e);
        return null;
    }
}

// Leaves whatever project is open (own, lead-viewed or supervised) and
// stops its live listener, so a later snapshot of the user's own project
// can't overwrite a trainee project being reviewed.
// JSON with object keys sorted, so two copies of a project compare equal
// whatever order Firestore returns their fields in.
function stableJson(v) {
    return JSON.stringify(v, (k, val) => (val && typeof val === 'object' && !Array.isArray(val))
        ? Object.keys(val).sort().reduce((o, key) => { o[key] = val[key]; return o; }, {})
        : val);
}

function leaveProjectContext() {
    flushPendingSave();
    // Saves still running belong to the project being left (see saveData), and
    // an update held for it must not be applied to whatever opens next.
    state._projectSession = (state._projectSession || 0) + 1;
    heldUpdate = null;
    applyHeldUpdate = null;
    rerenderWhenIdle = false;
    state._serverBase = null;
    state._heldLists = false; // any kept offline stay in local storage for next time
    if (window.unsubscribeProject) { window.unsubscribeProject(); window.unsubscribeProject = null; }
    state.currentProjectId = null;
    state.projectData = null;
    clearEntryForms();
    state.isReadOnly = false;
    state.isLeadViewing = false;
    state.isSupervisorViewing = false;
    state.supervisorTargetUid = null;
    state.leadTargetUid = null;
    state._readOnlySnapshot = null;
    stopReadOnlyLock();
    const ind = document.getElementById('readonly-indicator');
    if (ind) ind.classList.add('hidden');
    document.body.classList.remove('readonly-mode');
    const topBar = document.getElementById('top-bar');
    if (topBar) topBar.classList.add('hidden');
    const renameBtn = document.getElementById('btn-rename-project');
    if (renameBtn) renameBtn.style.display = 'none';
}

// Returns the primary/first measure — used for QIAT scoring, dashboard
// counts, and auto-generated report text so those stay consistent
// regardless of which measure tab the user currently has open.
function getPrimaryMeasure(d) {
    if (!d) return null;
    if (Array.isArray(d.measures) && d.measures.length > 0) return d.measures[0];
    return { chartData: d.chartData || [], chartSettings: d.chartSettings || {} };
}
window.getPrimaryMeasure = getPrimaryMeasure;

// ─── Clinical Templates ───────────────────────────────────────────────────────
const CLINICAL_TEMPLATES = [
    {
        id: 'mental-health-self-harm',
        title: 'Mental Health: Self-Harm',
        year: '2025 — check 2026 status',
        stage: 'All stages',
        color: 'rose',
        description: 'Risk assessment, safety planning, and early referral pathways for patients presenting with self-harm or suicidal ideation. Not one of RCEM\u2019s 2026 national topics, which are Care of Older People, Adolescent Mental Health, and Time Critical Medications \u2014 double-check rcem.ac.uk/quality-improvement if you want this one to count as national-programme evidence rather than a locally-relevant topic.',
        checklist: {
            problem_desc: 'Inconsistent risk assessment and safety planning documentation for patients presenting to the ED with self-harm or suicidal ideation.',
            aim: 'To improve compliance with RCEM self-harm standards by 30% within 12 months, ensuring all patients presenting with self-harm receive a documented risk assessment and safety plan before discharge.',
            outcome_measure: 'Proportion of patients presenting with self-harm who have a completed, documented risk assessment and safety plan prior to discharge.',
            process_measure: 'Proportion of clinicians using the trust safety planning proforma; number of patients referred to mental health liaison within 4 hours.',
            balance_measure: 'Average ED length of stay for mental health presentations; unplanned re-attendance rate within 72 hours.'
        },
        changeIdeas: [
            { title: 'Implement standardised safety planning proforma in EPR', description: 'Embed a mandatory safety planning template within the EPR clerking for all mental health triage presentations.' },
            { title: 'Targeted education session for ED clinicians', description: 'Run a focused training session on NICE self-harm guidelines and local referral pathways for all grades.' }
        ]
    },
    {
        id: 'delirium-screening',
        title: 'Care of Older People: Delirium Screening',
        year: '2025–2026',
        stage: 'Higher',
        color: 'blue',
        description: 'Improve 4AT delirium screening rates for patients aged 75+ presenting to the Emergency Department.',
        checklist: {
            problem_desc: 'Delirium is under-recognised in the ED, with low rates of formal 4AT screening in patients aged 75 and older.',
            aim: 'To improve the rate of documented 4AT delirium screening from 10% to 20% for patients aged 75+ presenting to the ED by August 2026.',
            outcome_measure: 'Percentage of patients aged 75+ receiving a documented delirium screen upon ED presentation.',
            process_measure: 'Type of screening tool utilised; screening rates across different shifts; role of the screening clinician.',
            balance_measure: 'Total ED length of stay for geriatric patients; time to initial clinical assessment.'
        },
        changeIdeas: [
            { title: 'Focused education on 4AT screening tool', description: 'Deliver education sessions on identifying delirium and using 4AT for all nursing and medical staff.' },
            { title: 'Establish inter-departmental handover protocol', description: 'Create a formal handover protocol between ED and geriatric medicine to ensure screening results are communicated at admission.' }
        ]
    },
    {
        id: 'time-critical-medications',
        title: 'Time-Critical Medications',
        year: '2025–2026',
        stage: 'All stages',
        color: 'amber',
        description: 'Eliminate delays in administering essential pharmacotherapy such as antibiotics in sepsis or anticonvulsants in status epilepticus.',
        checklist: {
            problem_desc: 'Delays in administration of time-critical medications in the ED result in avoidable patient harm.',
            aim: 'To reduce the median time to administration of antibiotics in sepsis to under 60 minutes from ED arrival, achieving compliance with RCEM time-critical medication standards.',
            outcome_measure: 'Median time (minutes) from ED arrival to first antibiotic dose in suspected sepsis.',
            process_measure: 'Proportion of sepsis cases with antibiotics prescribed within 30 minutes; rate of blood cultures prior to antibiotic administration.',
            balance_measure: 'Rate of inappropriate antibiotic prescribing; incidence of documented antibiotic allergy reactions.'
        },
        changeIdeas: [
            { title: 'Sepsis recognition prompt in triage EPR', description: 'Embed a mandatory sepsis screening question and automatic antibiotic alert within the triage EPR module.' },
            { title: 'Pre-draw antibiotic protocol for resus bay', description: 'Implement a nurse-initiated protocol to pre-draw and administer antibiotics in confirmed sepsis without waiting for a prescription.' }
        ]
    },
    {
        id: 'adolescent-mental-health',
        title: 'Adolescent Mental Health (HEEADSSS)',
        year: '2025–2026',
        stage: 'All stages',
        color: 'purple',
        description: 'Multi-domain HEEADSSS psychosocial screening for adolescent psychiatric emergencies in the ED.',
        checklist: {
            problem_desc: 'Adolescents presenting to the ED with mental health crises are not consistently receiving structured HEEADSSS psychosocial assessments, resulting in missed safeguarding concerns.',
            aim: 'To achieve compliance with HEEADSSS psychosocial screening documentation in 60% of adolescent mental health presentations within 12 months.',
            outcome_measure: 'Proportion of adolescent mental health presentations with a documented HEEADSSS assessment.',
            process_measure: 'Proportion of presentations with onward mental health referral documented; rate of safeguarding alerts raised.',
            balance_measure: 'ED length of stay for adolescent mental health presentations; rate of re-attendance within 7 days.'
        },
        changeIdeas: [
            { title: 'Introduce HEEADSSS proforma in EPR', description: 'Create an EPR proforma embedding the HEEADSSS domains for all adolescent mental health assessments.' },
            { title: 'Multi-disciplinary teaching on adolescent safeguarding', description: 'Deliver joint teaching with CAMHS on adolescent safeguarding, referral thresholds, and HEEADSSS assessment.' }
        ]
    },
    {
        id: 'paracetamol-overdose',
        title: 'Paracetamol Overdose Management',
        year: 'Not a national QIP',
        stage: 'All stages',
        color: 'emerald',
        description: 'Standardise blood testing timelines and treatment regimens for paracetamol overdose presentations. This is a genuinely useful clinical topic, but it doesn\u2019t currently carry RCEM national-programme status like the other starters here \u2014 good as your own locally-led QIP, just don\u2019t badge it as a national one on your ARCP paperwork.',
        checklist: {
            problem_desc: 'Variation in blood test timing and treatment decision-making in paracetamol overdose presentations to the ED.',
            aim: 'To achieve 90% compliance with RCEM paracetamol overdose blood testing timelines and treatment protocols, reducing variation in clinical management.',
            outcome_measure: 'Proportion of paracetamol overdose presentations with blood tests taken at the correct time (4 hours post-ingestion, or time of presentation if >4 hours).',
            process_measure: 'Proportion of cases with treatment decision documented using the paracetamol nomogram; rate of Pharmacy involvement.',
            balance_measure: 'Rate of under- or over-treatment; unplanned re-attendance rate within 72 hours.'
        },
        changeIdeas: [
            { title: 'Standardised paracetamol overdose EPR proforma', description: 'Introduce a structured EPR clerking proforma for all paracetamol overdose presentations with auto-calculated treatment prompts.' },
            { title: 'Treatment nomogram poster and EPR hyperlink', description: 'Place visual nomogram decision aids in resus and majors; embed as a hyperlink in the EPR drug prescribing module.' }
        ]
    },
    {
        id: 'generic-local-topic',
        title: 'Locally-Chosen Topic (Generic Starter)',
        year: 'Any',
        stage: 'All stages',
        color: 'slate',
        description: 'Not doing one of the topics above? Use this generic starter for a locally-chosen QIP. It fills in example outcome/process/balancing measures for the most common data types (proportion, time-based, and count) so you can see the pattern, then edit every field to match your own topic.',
        checklist: {
            problem_desc: '[Describe your local problem here] e.g. "Compliance with [local guideline/standard] is inconsistent in our department, leading to [patient impact]."',
            aim: '[Write your SMART aim here] e.g. "To improve [process] from X% to Y% for [patient group] by [date], as measured by [outcome measure]."',
            outcome_measure: 'Pick the data type that fits your topic and adapt the wording:\n- Proportion/%: Proportion of patients receiving [intervention] within [target time/standard].\n- Time-based: Median time (minutes) from [start event] to [end event].\n- Count: Number of documented errors/incidents/omissions per [week/month].',
            process_measure: 'Example: Proportion of staff using the new proforma/checklist/pathway; number of teaching sessions delivered; rate of correct tool selection.',
            balance_measure: 'Are you inadvertently slowing another process down or increasing workload elsewhere? Example: department length of stay, staff time burden, or an unintended rise in a different error type.'
        },
        changeIdeas: []
    }
];

window.CLINICAL_TEMPLATES = CLINICAL_TEMPLATES;
window.R = R; // expose renderer module for applyTemplate and other dynamic callers

console.log('App starting...');
window._qipModules = { state }; // expose for export functions
// Expose QIP Lead panel renderer for supervisor.js
window.renderQIPLeadPanelFn = function() {
    const panel = document.getElementById('qip-lead-panel');
    if (panel && state.currentUser) renderQIPLeadPanel(panel, db, state.currentUser.uid, state.currentProjectId);
};

// QIP Lead runtime state
state.isQIPLead = false;
state.qipLeadProjects = [];

// Master Admin runtime state
state.isMasterAdmin = false;
state.isAdminAccount = false; // signed in with one of ADMIN_EMAILS (may be working on own projects)
state.adminAllProjects = [];

(function cleanURL() {
    const url = new URL(window.location.href);
    const sensitiveParams = ['password', 'pass', 'pwd', 'passwd', 'secret', 'token', 'key', 'apikey'];
    let needsClean = false;
    
    sensitiveParams.forEach(param => {
        if (url.searchParams.has(param)) {
            url.searchParams.delete(param);
            needsClean = true;
        }
    });
    
    if (url.searchParams.has('email') && !url.searchParams.has('share')) {
        url.searchParams.delete('email');
        needsClean = true;
    }
    
    if (needsClean) {
        window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
    }
})();

Object.defineProperty(window, 'projectData', { get: () => state.projectData, set: (v) => state.projectData = v });

// ─── Collapsible sidebar nav groups ────────────────────────────────────────
// Maps each collapsible sidebar group id to the router view names it
// contains, so we can auto-expand the right group whenever the user
// navigates to a view inside a currently-collapsed section.
// Dashboard and Whole Project View sit above the groups, always visible.
const NAV_GROUP_VIEWS = {
    plan: ['checklist', 'charter', 'team', 'stakeholders'],
    diagnose: ['tools', 'surveys'],
    test: ['pdsa', 'data', 'results'],
    manage: ['gantt', 'action-plan', 'green'],
    review: ['supervisor', 'publish'],
    resources: ['intro', 'learn', 'aireview']
};
const NAV_GROUP_COLLAPSE_KEY = (groupId) => `qipNavGroupCollapsed_${groupId}`;

// Toggles (or forces via `expand`) a sidebar nav group open/closed, rotates
// its chevron, and persists the collapsed state to localStorage so it
// survives reloads.
// Only a click by the user is remembered (`persist`); automatic expansion on
// load or navigation isn't, so it can't be mistaken for a user preference.
window.toggleNavGroup = (groupId, expand, persist = true) => {
    const items = document.getElementById(`nav-group-items-${groupId}`);
    const header = document.querySelector(`.nav-group[data-group="${groupId}"] .nav-group-header`);
    if (!items) return;

    const shouldExpand = (typeof expand === 'boolean') ? expand : items.classList.contains('hidden');

    if (shouldExpand) {
        items.classList.remove('hidden');
    } else {
        items.classList.add('hidden');
    }

    const chevron = header ? header.querySelector('.nav-group-chevron') : null;
    if (chevron) chevron.style.transform = shouldExpand ? 'rotate(0deg)' : 'rotate(-90deg)';

    if (!persist) return;
    try {
        safeStorage.set(NAV_GROUP_COLLAPSE_KEY(groupId), shouldExpand ? '0' : '1');
    } catch (e) { /* localStorage unavailable — ignore */ }
};

// Force-expands whichever sidebar group contains the given view, e.g. so
// navigating straight to 'results' always reveals the Test & Learn group
// even if the user had collapsed it.
window.expandNavGroupForView = (view) => {
    const groupId = Object.keys(NAV_GROUP_VIEWS).find(g => NAV_GROUP_VIEWS[g].includes(view));
    if (groupId) window.toggleNavGroup(groupId, true, false);
};

// Applies any saved collapse state to all nav groups on load. Safe to call
// at top level here since app.js is a deferred `type="module"` script, so
// the DOM is already parsed by the time this file executes.
window.initNavGroups = () => {
    Object.keys(NAV_GROUP_VIEWS).forEach(groupId => {
        let collapsed = false;
        try { collapsed = safeStorage.get(NAV_GROUP_COLLAPSE_KEY(groupId)) === '1'; } catch (e) { /* ignore */ }
        window.toggleNavGroup(groupId, !collapsed, false);
    });
};
window.initNavGroups();

// First-time-ever nudge: a brand-new project (no checklist fields filled
// in at all) starts with only "Plan" expanded, so a first-time
// ST4 sees a short list of steps rather than 16 destinations across 5
// groups on day one. Only fires once ever, and only if the user has never
// manually customised a nav group before (so it never fights an explicit
// preference on later projects).
window.applyProgressiveNavDisclosure = () => {
    try {
        const anyCustomised = Object.keys(NAV_GROUP_VIEWS).some(g => safeStorage.get(NAV_GROUP_COLLAPSE_KEY(g)) !== null);
        if (anyCustomised) return;
        const c = (state.projectData && state.projectData.checklist) || {};
        const fields = ['problem_desc', 'problem_context', 'problem_evidence', 'aim', 'outcome_measure', 'process_measure', 'balance_measure', 'ethics', 'lit_review', 'learning_points', 'sustainability', 'results_analysis'];
        const filled = fields.filter(f => c[f] && String(c[f]).trim()).length;
        if (filled === 0) {
            Object.keys(NAV_GROUP_VIEWS).forEach(g => { if (g !== 'plan') window.toggleNavGroup(g, false); });
        }
    } catch (e) { /* localStorage unavailable — ignore, groups stay expanded */ }
};

window.router = (view) => {
    if (!['projects', 'learn', 'intro'].includes(view) && !state.projectData) { 
        showToast(state._ownProjectCount === 0 ? "Create your first project, then this opens." : "Open a project first, then this opens.", "info"); 
        return; 
    }
    
    const target = document.getElementById(`view-${view}`);
    const newPage = !!target && target.classList.contains('hidden');
    document.querySelectorAll('.view-section').forEach(el => el.classList.add('hidden'));
    if (target) target.classList.remove('hidden');
    // A new page starts at its top, not wherever the last one was scrolled to.
    if (newPage) document.getElementById('content-area')?.scrollTo(0, 0);
    
    document.querySelectorAll('.nav-btn').forEach(btn => { btn.classList.remove('bg-rcem-purple', 'text-white'); btn.removeAttribute('aria-current'); });
    const btn = document.getElementById(`nav-${view}`);
    if(btn) { btn.classList.add('bg-rcem-purple', 'text-white'); btn.setAttribute('aria-current', 'page'); }
    // nav-learn has a teal base colour — use inline style to guarantee white text when active
    const navLearnBtn = document.getElementById('nav-learn');
    if (navLearnBtn) navLearnBtn.style.color = (view === 'learn') ? 'white' : '';
    window.expandNavGroupForView(view);

    window.closeMobileMenu?.();

    if (state.isReadOnly && state.projectData && !state._readOnlySnapshot) {
        state._readOnlySnapshot = JSON.stringify(state.projectData);
    }

    if (view === 'supervisor') {
        R.updateNavigationUI(view);   // keep the sidebar chip in step with this project
        renderSupervisorDashboard();
    } else if (view === 'learn') {
        R.updateNavigationUI(view);
        renderLearn();
    } else {
        R.renderAll(view);
    }
    if (!state.isReadOnly) showPageBanner(view);
    nameThisPage(view);

    if (state.isReadOnly) startReadOnlyLock();
    rememberPlace(view);
};

// The browser tab, the history list and screen readers all say which page this
// is, and every page has one main heading.
function nameThisPage(view) {
    const nav = document.querySelector(`#nav-${view} .truncate`);
    const name = nav ? nav.textContent.trim() : ({ projects: 'My Projects' })[view] || '';
    const project = view !== 'projects' && state.projectData ? state.projectData.meta?.title : '';
    document.title = [name, project, 'QIP Assist'].filter(Boolean).join(' | ');
    const page = document.getElementById(`view-${view}`);
    if (page && name && !page.querySelector('h1')) {
        const h = document.createElement('h1');
        h.className = 'sr-only';
        h.textContent = name;
        page.prepend(h);
    }
}

// Browser Print prints the whole project from any page, so that page is
// filled in first (it was blank until it had been opened once).
let printedFrom = null;
window.addEventListener('beforeprint', () => {
    const full = document.getElementById('view-full');
    if (!state.projectData || !full || !full.classList.contains('hidden')) return;
    printedFrom = document.querySelector('.view-section:not(.hidden)');
    printedFrom?.classList.add('hidden');
    full.classList.remove('hidden');
    R.renderFullProject();
    window.__qipExporting = true;
    try { window.renderFullViewChart?.(); } finally { window.__qipExporting = false; }
});
window.addEventListener('afterprint', () => {
    if (!printedFrom) return;
    document.getElementById('view-full').classList.add('hidden');
    printedFrom.classList.remove('hidden');
    printedFrom = null;
});

// ── Back button and refresh ─────────────────────────────────────────────────
// Every page opened adds a browser history entry, so Back goes to the previous
// page (or shuts the open dialog) instead of leaving the app. The project and
// page are also remembered for this tab, so a refresh comes back to them.
const PLACE_KEY = 'qip_place';
let goingBack = false;
const isShareVisitor = () => state.isReadOnly && !state.currentUser;
function rememberPlace(view) {
    if (isShareVisitor()) return;
    const pid = view === 'projects' ? null : (state.currentProjectId || null);
    const own = !state.isReadOnly && !state.isSupervisorViewing && !state.isDemoMode;
    const now = window.history.state;
    if (!goingBack && !(now && now.qipView === view && now.qipProject === pid)) {
        const entry = { qipView: view, qipProject: pid, qipOwn: own };
        if (now && now.qipView) window.history.pushState(entry, ''); else window.history.replaceState(entry, '');
    }
    try {
        if (own && pid && state.currentUser) sessionStorage.setItem(PLACE_KEY, JSON.stringify({ uid: state.currentUser.uid, pid, view }));
        else if (view === 'projects') sessionStorage.removeItem(PLACE_KEY);
    } catch (e) { /* storage blocked: a refresh opens My Projects */ }
}
function placeToResume(user) {
    try {
        const p = JSON.parse(sessionStorage.getItem(PLACE_KEY) || 'null');
        return p && p.uid === user.uid && p.pid ? p : null;
    } catch (e) { return null; }
}
window.addEventListener('popstate', (e) => {
    const to = e.state;
    if (!to || !to.qipView || isShareVisitor() || (!state.currentUser && !state.isDemoMode)) return;
    flushPendingSave();
    const dialog = [...document.querySelectorAll('[role="dialog"].fixed.inset-0')].find(d => !d.classList.contains('hidden') && d.getClientRects().length);
    if (dialog) {
        // Stay on this page and shut the dialog, as Back does in a phone app.
        const v = document.querySelector('.view-section:not(.hidden)');
        window.history.pushState({ qipView: v ? v.id.replace('view-', '') : 'projects', qipProject: state.projectData ? state.currentProjectId : null, qipOwn: !state.isReadOnly }, '');
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return;
    }
    goingBack = true;
    try {
        if (to.qipView === 'projects' || (to.qipProject !== state.currentProjectId && !to.qipOwn)) window.returnToProjects();
        else if (to.qipProject === state.currentProjectId || !to.qipProject) window.router(to.qipView);
        else window.openProject(to.qipProject, to.qipView);
    } finally { goingBack = false; }
});

// ─── Read-only lock ───────────────────────────────────────────────────────────
// Anyone browsing someone else's project (QIP Lead, supervisor, admin, public
// share link) sees every field locked. saveData() already refuses to write;
// this stops the page looking editable. Controls inside [data-readonly-allow]
// (the supervisor's own comment/sign-off form) stay usable.
const READONLY_LOCK_SELECTOR = '.view-section input, .view-section textarea, .view-section select[data-edits], .view-section [contenteditable="true"]';
const READONLY_SKIP_INPUTS = new Set(['search', 'range', 'button', 'submit', 'hidden', 'reset']);
let readOnlyObserver = null;
let readOnlyLockQueued = false;

function lockReadOnlyControls() {
    readOnlyLockQueued = false;
    if (!state.isReadOnly) return;
    document.querySelectorAll(READONLY_LOCK_SELECTOR).forEach(el => {
        if (el.dataset.readonlyLocked || el.closest('[data-readonly-allow]')) return;
        if (el.getAttribute('contenteditable') === 'true') {
            el.setAttribute('contenteditable', 'false');
        } else if (el.tagName === 'INPUT' && READONLY_SKIP_INPUTS.has(el.type)) {
            return;
        } else if (el.tagName === 'SELECT' || (el.tagName === 'INPUT' && ['checkbox', 'radio', 'file', 'date', 'color', 'month', 'week'].includes(el.type))) {
            if (el.disabled) return;
            el.disabled = true;
        } else {
            if (el.readOnly) return;
            el.readOnly = true;
        }
        el.dataset.readonlyLocked = '1';
    });
}

function queueReadOnlyLock() {
    if (readOnlyLockQueued) return;
    readOnlyLockQueued = true;
    requestAnimationFrame(lockReadOnlyControls);
}

function startReadOnlyLock() {
    queueReadOnlyLock();
    if (readOnlyObserver) return;
    const root = document.getElementById('view-dashboard')?.parentElement;
    if (!root || typeof MutationObserver === 'undefined') return;
    readOnlyObserver = new MutationObserver(() => { if (state.isReadOnly) queueReadOnlyLock(); });
    readOnlyObserver.observe(root, { childList: true, subtree: true });
}

function stopReadOnlyLock() {
    if (readOnlyObserver) { readOnlyObserver.disconnect(); readOnlyObserver = null; }
    document.querySelectorAll('[data-readonly-locked]').forEach(el => {
        if (el.getAttribute('contenteditable') === 'false') el.setAttribute('contenteditable', 'true');
        else if ('disabled' in el && el.disabled) el.disabled = false;
        if ('readOnly' in el) el.readOnly = false;
        delete el.dataset.readonlyLocked;
    });
}

// Viewing choices (which measure tab, which chart type) change the project
// object too. In read-only mode, accept them as the new baseline instead of
// reverting them as if they were edits — otherwise viewers can't change view.
// Real edits can't be pending here: they are reverted as soon as they're saved.
window.acceptReadOnlyViewChange = function() {
    if (state.isReadOnly && state.projectData) state._readOnlySnapshot = JSON.stringify(state.projectData);
};
// Stores a viewing choice: kept locally when read-only, otherwise saved
// without becoming an Undo step.
window.saveViewChoice = function() {
    if (state.isReadOnly) window.acceptReadOnlyViewChange();
    else if (window.saveData) window.saveData(true);
};

// Called when saveData() is refused in read-only mode: put back the copy of
// the project we opened, redraw, and say why nothing was saved.
let lastReadOnlyToast = 0;
let lastReadOnlyRedraw = 0;
let revertingReadOnly = false;
function revertReadOnlyEdit() {
    const snap = state._readOnlySnapshot;
    if (revertingReadOnly || !snap || !state.projectData) return;
    if (JSON.stringify(state.projectData) === snap) return;
    state.projectData = JSON.parse(snap);
    if (window.syncActiveMeasureRefs) window.syncActiveMeasureRefs();
    // Redraw so the screen matches the data again — but never in a loop, in
    // case a page saves while it renders.
    const current = document.querySelector('.view-section:not(.hidden)');
    const view = current ? current.id.replace('view-', '') : 'dashboard';
    if (view !== 'projects' && Date.now() - lastReadOnlyRedraw > 500) {
        lastReadOnlyRedraw = Date.now();
        revertingReadOnly = true;
        try { window.router(view); } finally { revertingReadOnly = false; }
    }
    if (Date.now() - lastReadOnlyToast > 4000) {
        lastReadOnlyToast = Date.now();
        showToast("You're viewing this project read-only — changes aren't saved.", 'info');
    }
}

// ==========================================
// HOW-TO GUIDE MODAL
// ==========================================
// ─── Education Hub (Learn Panel) — redirects to full Learn view ──────────────
window.showLearnPanel = function() { window.router('learn'); };


// ─── Read-only review exit dispatcher ─────────────────────────────────────────
// Called by the Exit button in the amber read-only banner (works from any page)
window.exitReadOnlyReview = function() {
    if (state.isSupervisorViewing) {
        window.returnFromSupervisorView();
    } else if (state.isLeadViewing) {
        window.returnFromLeadView();
    } else {
        window.returnToProjects();
    }
};

// Shows the amber read-only banner with a contextual Exit button.
// context: 'lead' | 'supervisor' | null (null = no exit target, e.g. public share link)
function showReadOnlyBanner(projectTitle, context, ownerName) {
    const ind = document.getElementById('readonly-indicator');
    const lbl = document.getElementById('readonly-indicator-label');
    const exitBtn = document.getElementById('readonly-indicator-exit');
    if (!ind) return;
    ind.classList.remove('hidden');
    document.body.classList.add('readonly-mode');
    if (lbl) {
        lbl.textContent = projectTitle ? `Read-Only Mode — ${projectTitle}` : 'Read-Only Mode';
    }
    if (context === 'share') {
        // Someone with the link has no projects of their own here: take away
        // the controls that can't work for them (styles.css .share-visitor).
        document.body.classList.add('share-visitor');
        if (lbl) lbl.textContent = `Shared copy of ${ownerName ? ownerName + "'s" : "a colleague's"} project: you can look at everything but not change it.`;
    }
    if (exitBtn) {
        if (context === 'lead') {
            exitBtn.textContent = 'Exit to QIP Lead Overview';
            exitBtn.classList.remove('hidden');
        } else if (context === 'supervisor') {
            exitBtn.textContent = 'Exit to Supervisor Overview';
            exitBtn.classList.remove('hidden');
        } else {
            exitBtn.classList.add('hidden');
        }
    }
}


// ─── Rename Project ───────────────────────────────────────────────────────────
window.renameProject = function() {
    if (!state.projectData || state.isReadOnly || state.isSupervisorViewing) return;
    const currentTitle = state.projectData.meta?.title || '';
    showInputModal(
        'Rename Project',
        [{ id: 'new_title', label: 'Project Title', type: 'text', value: currentTitle, placeholder: 'Enter project title...' }],
        async (vals) => {
            const newTitle = (vals.new_title || '').trim();
            if (!newTitle) { showToast('Title cannot be empty', 'error'); return; }
            if (newTitle === currentTitle) return;
            if (!state.projectData.meta) state.projectData.meta = {};
            state.projectData.meta.title = newTitle;
            const headerTitle = document.getElementById('project-header-title');
            if (headerTitle) headerTitle.textContent = newTitle;
            await window.saveData(false);
            showToast('Project renamed to "' + newTitle + '"', 'success');
        },
        'Rename'
    );
};

// ─── Clinical Templates Modal ─────────────────────────────────────────────────
window.showTemplatesModal = function() {
    let modal = document.getElementById('templates-modal');
    if (!modal) {
        const colorMap = {
            rose: 'bg-rose-50 border-rose-200 text-rose-800',
            blue: 'bg-blue-50 border-blue-200 text-blue-800',
            amber: 'bg-amber-50 border-amber-200 text-amber-800',
            purple: 'bg-purple-50 border-purple-200 text-purple-800',
            emerald: 'bg-emerald-50 border-emerald-200 text-emerald-800',
            slate: 'bg-slate-50 border-slate-300 text-slate-800'
        };
        const btnMap = {
            rose: 'bg-rose-600 hover:bg-rose-700',
            blue: 'bg-blue-600 hover:bg-blue-700',
            amber: 'bg-amber-700 hover:bg-amber-800',
            purple: 'bg-purple-600 hover:bg-purple-700',
            emerald: 'bg-emerald-600 hover:bg-emerald-700',
            slate: 'bg-slate-600 hover:bg-slate-700'
        };
        modal = document.createElement('div');
        modal.id = 'templates-modal';
        modal.className = 'fixed inset-0 bg-black/60 z-[9999] flex items-center justify-center p-4';
        modal.innerHTML = `
            <div class="bg-white rounded-2xl shadow-2xl w-full max-w-2xl mx-auto overflow-hidden" style="max-height:90vh;display:flex;flex-direction:column">
                <div class="bg-gradient-to-r from-amber-500 to-orange-500 text-white px-6 py-5 flex-shrink-0">
                    <div class="flex items-center justify-between">
                        <div class="flex items-center gap-3">
                            <i data-lucide="layout-template" class="w-6 h-6"></i>
                            <div>
                                <h2 class="text-lg font-bold">Clinical topic templates</h2>
                                <p class="text-xs text-amber-100">Starters based on RCEM national QIP topics and common ED problems — pre-filled aims, measures & change ideas to edit</p>
                            </div>
                        </div>
                        <button aria-label="Close" onclick="document.getElementById('templates-modal').remove()" class="p-2 hover:bg-white/20 rounded-lg transition-colors">
                            <i data-lucide="x" class="w-5 h-5"></i>
                        </button>
                    </div>
                </div>
                <div class="overflow-y-auto p-6 space-y-4">
                    <p class="text-sm text-slate-600">Select a template to pre-fill your current project's aim statement, measures, and change ideas. <strong>Your existing data will not be overwritten</strong> unless a field is currently empty.</p>
                    ${CLINICAL_TEMPLATES.map(t => `
                    <div class="border-2 ${colorMap[t.color]||'border-slate-200 bg-slate-50'} rounded-xl p-4">
                        <div class="flex items-start justify-between gap-3">
                            <div class="flex-1">
                                <div class="flex items-center gap-2 flex-wrap mb-1">
                                    <span class="font-bold text-sm">${t.title}</span>
                                    <span class="text-[10px] px-1.5 py-0.5 rounded bg-white/70 border font-medium">${t.year}</span>
                                    <span class="text-[10px] px-1.5 py-0.5 rounded bg-white/70 border font-medium">${t.stage}</span>
                                </div>
                                <p class="text-xs leading-relaxed">${t.description}</p>
                                <div class="mt-2 flex flex-wrap gap-1">
                                    ${t.changeIdeas.map(ci => `<span class="text-[10px] px-2 py-0.5 rounded-full bg-white/60 border">${ci.title}</span>`).join('')}
                                </div>
                            </div>
                            <button onclick="window.applyTemplate('${t.id}')" class="flex-shrink-0 px-3 py-1.5 text-xs font-bold text-white rounded-lg transition-colors ${btnMap[t.color]||'bg-slate-600 hover:bg-slate-700'}">
                                Apply
                            </button>
                        </div>
                    </div>`).join('')}
                </div>
                <div class="flex-shrink-0 px-6 py-4 border-t border-slate-100 bg-slate-50">
                    <button onclick="document.getElementById('templates-modal').remove()" class="w-full py-2 text-sm font-bold text-slate-700 hover:text-slate-900 transition-colors">Close</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        if (typeof lucide !== 'undefined') lucide.createIcons();
    } else {
        modal.classList.remove('hidden');
        modal.classList.add('flex');
    }
};

window.applyTemplate = function(templateId) {
    const t = CLINICAL_TEMPLATES.find(x => x.id === templateId);
    if (!t) return;

    if (!state.projectData) {
        showToast('Open a project first to apply a template.', 'info');
        return;
    }

    const d = state.projectData;
    if (!d.checklist) d.checklist = {};

    // Apply checklist fields only if currently empty
    Object.entries(t.checklist).forEach(([k, v]) => {
        if (!d.checklist[k]) d.checklist[k] = v;
    });

    // Add change ideas (always adds — user can delete unwanted ones)
    if (!Array.isArray(d.changeIdeas)) d.changeIdeas = [];
    t.changeIdeas.forEach(ci => {
        d.changeIdeas.push({
            id: 'ci-tmpl-' + Date.now() + '-' + Math.random().toString(36).slice(2),
            title: ci.title,
            description: ci.description,
            driverLink: '',
            status: 'planning',
            pdsaCycles: []
        });
    });

    // Sync flat pdsa
    d.pdsa = (d.changeIdeas || []).flatMap(idea => (idea.pdsaCycles || []));

    if (window.saveData) window.saveData();

    // Close modal and navigate
    const modal = document.getElementById('templates-modal');
    if (modal) modal.remove();

    showToast('Template applied — change ideas added and aim fields pre-filled where empty.', 'success');

    // Re-render current view
    const currentView = document.querySelector('.view-section:not(.hidden)');
    if (currentView) {
        const viewName = currentView.id.replace('view-', '');
        if (viewName === 'pdsa') { if (window.R?.renderPDSA) window.R.renderPDSA(); }
        else if (viewName === 'checklist') { if (window.R?.renderChecklist) window.R.renderChecklist(); }
    }
};

// ─── EM QIAT Journal ─────────────────────────────────────────────────────────
const QI_JOURNEY_PHASES = [
    { id: 'creatingConditions', title: 'Creating Conditions', description: 'Securing organisational support, building relationships, establishing governance, and creating the conditions necessary for improvement work to begin.' },
    { id: 'understandingSystems', title: 'Understanding Systems', description: 'Mapping processes, collecting baseline data, conducting root cause analysis (driver diagrams, fishbone, 5 Whys), and understanding the problem from a systems perspective.' },
    { id: 'developingAims', title: 'Developing Aims', description: 'Writing a SMART aim, defining outcome, process, and balancing measures, and linking the aim to national standards and local context.' },
    { id: 'leadershipTeams', title: 'Leadership & Teams', description: 'Recruiting and engaging the improvement team, managing stakeholders, facilitating meetings, addressing resistance, and demonstrating leadership skills.' },
    { id: 'projectManagement', title: 'Project Management & Communication', description: 'Planning and running PDSA cycles, managing timelines, presenting progress to governance, and disseminating findings.' }
];
const RATING_LABELS = { 1: 'Awareness', 2: 'Understanding', 3: 'Ability', 4: 'Proficiency' };
const RATING_COLORS = { 1: 'bg-red-100 text-red-700', 2: 'bg-amber-100 text-amber-700', 3: 'bg-blue-100 text-blue-700', 4: 'bg-emerald-100 text-emerald-700' };
const LAT_DOMAINS = [
    { id: 'patientSafety', title: 'Patient Safety Culture', desc: 'Demonstrate leadership in promoting a culture of safety, openness, and learning from error.' },
    { id: 'teamCulture', title: 'Team Working & Culture', desc: 'Build and sustain effective teams, manage conflict, and support colleague development.' },
    { id: 'emotionalIntelligence', title: 'Emotional Intelligence', desc: 'Show self-awareness, empathy, and the ability to manage your own and others\' emotional responses under pressure.' },
    { id: 'strategicInfluence', title: 'Strategic Influence & Vision', desc: 'Communicate a clear vision, influence decision-makers, and align improvement work with organisational priorities.' },
    { id: 'serviceImprovement', title: 'Service Improvement Leadership', desc: 'Lead systematic improvement, facilitate change, and sustain new standards beyond the initial project.' }
];
const ED_LOG_TYPES = ['Regional QI Training Day', 'National QI Course', 'Online Module (e.g. IHI)', 'QI Conference', 'Departmental QI Meeting', 'Mentorship/Coaching', 'Self-Directed Learning', 'Other'];

window.showEMQIATModal = function() {
    const d = state.projectData;
    if (!d) { showToast('Open a project first', 'info'); return; }
    if (!d.emqiat) d.emqiat = {};
    const em = d.emqiat;
    if (!em.qiJourney) em.qiJourney = {};
    if (!Array.isArray(em.educationLog)) em.educationLog = [];
    if (!em.lat) em.lat = {};
    const isHigher = d.meta?.trainingStage === 'higher';
    let modal = document.getElementById('emqiat-modal');
    if (modal) modal.remove();
    modal = document.createElement('div');
    modal.id = 'emqiat-modal';
    modal.className = 'fixed inset-0 bg-black/60 z-[9999] flex items-center justify-center p-4';
    modal.innerHTML = `
        <div class="bg-white rounded-2xl shadow-2xl w-full max-w-3xl mx-auto overflow-hidden" style="max-height:90vh;display:flex;flex-direction:column">
            <div class="bg-gradient-to-r from-emerald-600 to-teal-600 text-white px-6 py-5 flex-shrink-0">
                <div class="flex items-center justify-between">
                    <div class="flex items-center gap-3">
                        <i data-lucide="file-badge" class="w-6 h-6"></i>
                        <div>
                            <h2 class="text-lg font-bold">PDP &amp; QI Journey Log</h2>
                            <p class="text-xs text-emerald-100">SLO 11 &amp; 12 development tracker — PDP goals, QI-journey maturity ratings, education log, and CCT summary. This feeds suggestions into the EM QIAT form under “SLO 11 Sign-off”, but is a separate journal, not the sign-off form itself.</p>
                        </div>
                    </div>
                    <button aria-label="Close" onclick="document.getElementById('emqiat-modal').remove()" class="p-2 hover:bg-white/20 rounded-lg transition-colors"><i data-lucide="x" class="w-5 h-5"></i></button>
                </div>
            </div>
            <div class="overflow-y-auto p-6 space-y-6">
                <div class="bg-white border border-slate-200 rounded-xl p-5">
                    <h3 class="font-bold text-slate-800 mb-4 flex items-center gap-2"><i data-lucide="target" class="w-4 h-4 text-emerald-600"></i> QI Personal Development Plan</h3>
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                            <label class="block text-sm font-medium text-slate-700 mb-1">Goals for This Year</label>
                            <textarea aria-label="Goals for this year" onchange="window.saveEMQIATField('pdpGoals', this.value)" class="w-full p-3 border border-slate-300 rounded-lg text-sm min-h-[80px]" placeholder="What QI skills do you aim to develop this year?">${escapeHtml(em.pdpGoals||'')}</textarea>
                        </div>
                        <div>
                            <label class="block text-sm font-medium text-slate-700 mb-1">Review of Previous Year</label>
                            <textarea aria-label="Review of previous year" onchange="window.saveEMQIATField('pdpReview', this.value)" class="w-full p-3 border border-slate-300 rounded-lg text-sm min-h-[80px]" placeholder="Reflect on last year — what did you achieve and what would you do differently?">${escapeHtml(em.pdpReview||'')}</textarea>
                        </div>
                    </div>
                </div>
                <div class="bg-white border border-slate-200 rounded-xl p-5">
                    <h3 class="font-bold text-slate-800 mb-1 flex items-center gap-2"><i data-lucide="map" class="w-4 h-4 text-blue-600"></i> QI Journey — Personal Involvement</h3>
                    <p class="text-xs text-slate-500 mb-4">Rate your involvement in each phase: 1 = Awareness | 2 = Understanding | 3 = Ability | 4 = Proficiency</p>
                    <div class="space-y-4">
                        ${QI_JOURNEY_PHASES.map(phase => {
                            const phData = em.qiJourney[phase.id] || { rating: 0, evidence: '' };
                            const rv = phData.rating || 0;
                            return `<div class="border border-slate-100 rounded-lg p-4 bg-slate-50/50">
                                <div class="flex flex-col sm:flex-row items-start justify-between gap-2 sm:gap-4 mb-3">
                                    <div class="flex-1">
                                        <div class="font-bold text-sm text-slate-800 mb-0.5">${phase.title}</div>
                                        <p class="text-xs text-slate-500 leading-relaxed">${phase.description}</p>
                                    </div>
                                    <div class="flex-shrink-0 text-center">
                                        <select aria-label="${phase.title}: your rating" onchange="window.saveEMQIATJourney('${phase.id}', 'rating', parseInt(this.value))" class="text-xs border rounded px-2 py-1.5 bg-white font-bold">
                                            <option value="0" ${rv ? '' : 'selected'}>Not rated yet</option>
                                            ${[1,2,3,4].map(v => `<option value="${v}" ${rv===v?'selected':''}>${v} — ${RATING_LABELS[v]}</option>`).join('')}
                                        </select>
                                        
                                    </div>
                                </div>
                                <textarea aria-label="${phase.title}: your evidence" onchange="window.saveEMQIATJourney('${phase.id}', 'evidence', this.value)" class="w-full p-2 border border-slate-200 rounded text-xs min-h-[60px] bg-white" placeholder="Specific evidence of your involvement — actions taken, contributions, learning points...">${escapeHtml(phData.evidence||'')}</textarea>
                            </div>`;
                        }).join('')}
                    </div>
                </div>
                <div class="bg-white border border-slate-200 rounded-xl p-5">
                    <div class="flex items-center justify-between mb-4">
                        <h3 class="font-bold text-slate-800 flex items-center gap-2"><i data-lucide="book-open" class="w-4 h-4 text-purple-600"></i> QI Education Log</h3>
                        <button onclick="window.addEducationEntry()" class="text-xs bg-slate-800 text-white px-2.5 py-1.5 rounded flex items-center gap-1 hover:bg-slate-700"><i data-lucide="plus" class="w-3 h-3"></i> Add Activity</button>
                    </div>
                    <div id="education-log-list">
                        ${em.educationLog.length === 0 ? '<p class="text-xs text-slate-400 italic py-2">No QI education activities logged yet. Add courses, training days, conferences, and online modules.</p>' :
                        em.educationLog.map((entry, ei) => `
                        <div class="border border-slate-200 rounded-lg p-3 mb-2 bg-slate-50" id="edu-entry-${ei}">
                            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-2">
                                <input type="date" aria-label="Activity ${ei + 1}: date" value="${escapeHtml(entry.date||'')}" onchange="window.updateEducationEntry(${ei},'date',this.value)" class="p-1.5 border border-slate-200 rounded text-xs bg-white">
                                <select aria-label="Activity ${ei + 1}: type" onchange="window.updateEducationEntry(${ei},'type',this.value)" class="p-1.5 border border-slate-200 rounded text-xs bg-white">${ED_LOG_TYPES.map(t => `<option value="${t}" ${entry.type===t?'selected':''}>${t}</option>`).join('')}</select>
                                <input type="text" aria-label="Activity ${ei + 1}: provider" value="${escapeHtml(entry.provider||'')}" placeholder="Provider / organisation" onchange="window.updateEducationEntry(${ei},'provider',this.value)" class="p-1.5 border border-slate-200 rounded text-xs bg-white">
                                <div class="flex gap-1 items-center">
                                    <input type="number" aria-label="Activity ${ei + 1}: hours" min="0" max="40" step="0.5" value="${escapeHtml(String(entry.hours||''))}" placeholder="Hrs" onchange="window.updateEducationEntry(${ei},'hours',this.value)" class="flex-1 p-1.5 border border-slate-200 rounded text-xs bg-white">
                                    <button aria-label="Delete activity ${ei + 1}" onclick="window.deleteEducationEntry(${ei})" class="text-red-400 hover:text-red-600 p-1"><i data-lucide="trash-2" class="w-3 h-3"></i></button>
                                </div>
                            </div>
                            <textarea aria-label="Activity ${ei + 1}: reflection" onchange="window.updateEducationEntry(${ei},'reflection',this.value)" placeholder="Brief reflection on key learning..." class="w-full p-1.5 border border-slate-200 rounded text-xs min-h-[40px] bg-white">${escapeHtml(entry.reflection||'')}</textarea>
                        </div>`).join('')}
                    </div>
                </div>
                <div class="bg-white border border-slate-200 rounded-xl p-5">
                    <h3 class="font-bold text-slate-800 mb-1 flex items-center gap-2"><i data-lucide="award" class="w-4 h-4 text-amber-600"></i> Leadership notes (personal)</h3>
                    <p class="text-xs text-slate-500 mb-4">Your own notes on how your leadership has developed, under five headings. This is not an official RCEM form: use it to gather examples for your portfolio.</p>
                    <div class="space-y-3">
                        ${LAT_DOMAINS.map(dom => `
                        <div class="border border-slate-100 rounded-lg p-4">
                            <div class="font-bold text-sm text-slate-800 mb-0.5">${dom.title}</div>
                            <p class="text-xs text-slate-500 mb-2 leading-relaxed">${dom.desc}</p>
                            <textarea aria-label="${dom.title}: your notes" onchange="window.saveEMQIATLAT('${dom.id}', this.value)" class="w-full p-2 border border-slate-200 rounded text-xs min-h-[60px] bg-slate-50/50" placeholder="Evidence of your leadership in this domain...">${escapeHtml((em.lat||{})[dom.id]||'')}</textarea>
                        </div>`).join('')}
                    </div>
                </div>
                ${isHigher ? `
                <div class="bg-white border border-emerald-200 rounded-xl p-5">
                    <h3 class="font-bold text-slate-800 mb-1 flex items-center gap-2"><i data-lucide="graduation-cap" class="w-4 h-4 text-emerald-600"></i> CCT Journey Summary <span class="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold ml-1">Final year</span></h3>
                    <p class="text-xs text-slate-500 mb-3">Required at final ARCP. Reflect on your development as an improvement leader throughout training and your vision for continued QI leadership as a consultant.</p>
                    <textarea aria-label="CCT journey summary" onchange="window.saveEMQIATField('cctSummary', this.value)" class="w-full p-3 border border-slate-300 rounded-lg text-sm min-h-[150px]" placeholder="Reflect on your progression across training stages, key learning moments, how you have changed practice, and how you will embed QI as a consultant...">${escapeHtml(em.cctSummary||'')}</textarea>
                </div>` : `
                <div class="bg-slate-50 border border-slate-200 rounded-xl p-4 text-center">
                    <p class="text-xs text-slate-400"><i data-lucide="lock" class="w-3 h-3 inline mr-1"></i> CCT Journey Summary is available for Higher trainees. Set your training stage in project settings.</p>
                </div>`}
            </div>
            <div class="flex-shrink-0 px-6 py-4 border-t border-slate-100 bg-slate-50 flex justify-between items-center">
                <span class="text-xs text-slate-400">All changes auto-save to your project</span>
                <button onclick="document.getElementById('emqiat-modal').remove()" class="px-4 py-2 text-sm font-bold text-slate-700 hover:text-slate-900 bg-white border border-slate-200 rounded-lg transition-colors">Close</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
    if (typeof lucide !== 'undefined') lucide.createIcons();
};

window.saveEMQIATField = function(field, value) {
    const d = state.projectData; if (!d) return;
    if (!d.emqiat) d.emqiat = {};
    d.emqiat[field] = value;
    if (window.saveData) window.saveData();
};
window.saveEMQIATJourney = function(phase, field, value) {
    const d = state.projectData; if (!d) return;
    if (!d.emqiat) d.emqiat = {};
    if (!d.emqiat.qiJourney) d.emqiat.qiJourney = {};
    if (!d.emqiat.qiJourney[phase]) d.emqiat.qiJourney[phase] = { rating: 0, evidence: '' };
    d.emqiat.qiJourney[phase][field] = value;
    if (window.saveData) window.saveData();
};
window.saveEMQIATLAT = function(domain, value) {
    const d = state.projectData; if (!d) return;
    if (!d.emqiat) d.emqiat = {};
    if (!d.emqiat.lat) d.emqiat.lat = {};
    d.emqiat.lat[domain] = value;
    if (window.saveData) window.saveData();
};
window.addEducationEntry = function() {
    const d = state.projectData; if (!d) return;
    if (!d.emqiat) d.emqiat = {};
    if (!Array.isArray(d.emqiat.educationLog)) d.emqiat.educationLog = [];
    d.emqiat.educationLog.push({ date: '', type: ED_LOG_TYPES[0], provider: '', hours: '', reflection: '' });
    if (window.saveData) window.saveData();
    window.showEMQIATModal();
};
window.deleteEducationEntry = function(idx) {
    const d = state.projectData; if (!d?.emqiat?.educationLog) return;
    d.emqiat.educationLog.splice(idx, 1);
    if (window.saveData) window.saveData();
    window.showEMQIATModal();
};
window.updateEducationEntry = function(idx, field, value) {
    const d = state.projectData; if (!d?.emqiat?.educationLog?.[idx]) return;
    d.emqiat.educationLog[idx][field] = value;
    if (window.saveData) window.saveData();
};


// ─── Chart Event Markers ──────────────────────────────────────────────────────
window.showEventMarkersPanel = function() {
    const d = state.projectData; if (!d) return;
    if (!Array.isArray(d.chartEvents)) d.chartEvents = [];
    let modal = document.getElementById('chart-events-modal');
    if (modal) modal.remove();
    modal = document.createElement('div');
    modal.id = 'chart-events-modal';
    modal.className = 'fixed inset-0 bg-black/60 z-[9999] flex items-center justify-center p-4';
    modal.setAttribute('aria-label', 'Chart event markers');
    modal.innerHTML = `
        <div class="bg-white rounded-2xl shadow-xl w-full max-w-md mx-auto">
            <div class="bg-gradient-to-r from-teal-600 to-cyan-600 text-white px-5 py-4 rounded-t-2xl flex items-center justify-between">
                <div class="flex items-center gap-2"><i data-lucide="flag" class="w-5 h-5"></i><span class="font-bold">Chart Event Markers</span></div>
                <button aria-label="Close" onclick="document.getElementById('chart-events-modal').remove()" class="p-1.5 hover:bg-white/20 rounded-lg"><i data-lucide="x" class="w-4 h-4"></i></button>
            </div>
            <div class="p-5">
                <p class="text-xs text-slate-500 mb-4">Annotate your run chart at the exact point a change was introduced. These appear as coloured vertical lines — distinct from the PDSA phase markers already shown.</p>
                <div class="bg-teal-50 border border-teal-200 rounded-xl p-4 mb-4 readonly-hide">
                    <div class="font-bold text-sm text-teal-800 mb-3">Add New Marker</div>
                    <div class="grid grid-cols-2 gap-3 mb-3">
                        <div>
                            <label for="em-date" class="text-xs font-medium text-slate-600 mb-1 block">Date</label>
                            <input type="date" id="em-date" class="w-full p-2 border border-slate-300 rounded text-xs bg-white">
                        </div>
                        <div>
                            <label for="em-color" class="text-xs font-medium text-slate-600 mb-1 block">Colour</label>
                            <select id="em-color" class="w-full p-2 border border-slate-300 rounded text-xs bg-white">
                                <option value="#14b8a6">Teal — change introduced</option>
                                <option value="#6366f1">Indigo — milestone</option>
                                <option value="#ef4444">Red — adverse event</option>
                                <option value="#f59e0b">Amber — pause/review</option>
                            </select>
                        </div>
                    </div>
                    <input type="text" id="em-label" aria-label="Label for this marker" placeholder="Label (e.g. New proforma launched)" class="w-full p-2 border border-slate-300 rounded text-xs bg-white mb-3">
                    <button onclick="window.addEventMarker()" class="w-full bg-teal-600 hover:bg-teal-700 text-white py-2 rounded-lg text-xs font-bold">Add to Chart</button>
                </div>
                <div id="event-markers-list">
                    ${d.chartEvents.length === 0 ? '<p class="text-xs text-slate-400 italic text-center py-2">No custom markers yet</p>' :
                    d.chartEvents.map((ev, i) => `
                    <div class="flex items-center gap-2 py-2 border-b border-slate-100 last:border-0">
                        <span class="w-3 h-3 rounded-full flex-shrink-0" style="background:${/^#[0-9a-f]{3,8}$/i.test(ev.color || '') ? ev.color : '#14b8a6'}"></span>
                        <span class="text-xs font-mono text-slate-500 flex-shrink-0">${escapeHtml(formatUkDate(ev.date))}</span>
                        <span class="text-xs text-slate-700 flex-1 truncate">${escapeHtml(ev.label)}</span>
                        <button aria-label="Delete marker: ${escapeHtml(ev.label)}" title="Delete" onclick="window.deleteEventMarker(${i})" class="text-red-400 hover:text-red-600 flex-shrink-0 readonly-hide"><i data-lucide="trash-2" class="w-3 h-3"></i></button>
                    </div>`).join('')}
                </div>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
    if (typeof lucide !== 'undefined') lucide.createIcons();
};
window.addEventMarker = function() {
    const d = state.projectData; if (!d) return;
    const date = document.getElementById('em-date')?.value;
    const label = document.getElementById('em-label')?.value?.trim();
    const color = document.getElementById('em-color')?.value || '#14b8a6';
    if (!date || !label) { showToast('Date and label are both required', 'error'); return; }
    if (!Array.isArray(d.chartEvents)) d.chartEvents = [];
    d.chartEvents.push({ id: Date.now().toString(), date, label, color });
    d.chartEvents.sort((a, b) => a.date.localeCompare(b.date));
    if (window.saveData) window.saveData();
    if (window.renderChart) window.renderChart();
    window.showEventMarkersPanel();
    showToast('Marker added', 'success');
};
window.deleteEventMarker = function(idx) {
    const d = state.projectData; if (!d?.chartEvents) return;
    d.chartEvents.splice(idx, 1);
    if (window.saveData) window.saveData();
    if (window.renderChart) window.renderChart();
    window.showEventMarkersPanel();
    showToast('Marker removed', 'success');
};

// ─── Project Snapshots ────────────────────────────────────────────────────────
window.takeProjectSnapshot = function(label) {
    const d = state.projectData; if (!d) return;
    // Worked out on a copy of the list, so a snapshot that turns out not to fit
    // leaves the earlier ones as they were.
    const kept = (Array.isArray(d.snapshots) ? d.snapshots : []).slice(-9);
    const bytes = () => projectBytes({ ...d, snapshots: kept });
    const snapLabel = label || ('Snapshot — ' + new Date().toLocaleString('en-GB', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' }));
    kept.push({ id: Date.now().toString(), label: snapLabel, timestamp: new Date().toISOString(),
        data: JSON.parse(JSON.stringify({ checklist: d.checklist, changeIdeas: d.changeIdeas, pdsa: d.pdsa, chartData: d.chartData,
            measures: d.measures, activeMeasureId: d.activeMeasureId })) }); // measures/activeMeasureId captured so multi-measure projects restore fully, not just the active measure
    // Snapshots live inside the project, which can't pass 1 MiB. Drop the
    // oldest ones to stay well under; if even one won't fit, don't keep it.
    let dropped = 0;
    while (kept.length > 1 && bytes() > SNAPSHOT_BUDGET) { kept.shift(); dropped++; }
    if (bytes() > SNAPSHOT_BUDGET) {
        showToast('This project is too big for snapshots. Use Export → backup file instead.', 'error');
        return;
    }
    d.snapshots = kept;
    if (window.saveData) window.saveData();
    showToast('Snapshot saved: ' + snapLabel + (dropped ? ` (oldest ${dropped} removed to stay under the size limit)` : ''), 'success');
};
window.showSnapshotHistory = function() {
    const d = state.projectData; if (!d) return;
    const snaps = d.snapshots || [];
    let modal = document.getElementById('snapshots-modal');
    if (modal) modal.remove();
    modal = document.createElement('div');
    modal.id = 'snapshots-modal';
    modal.className = 'fixed inset-0 bg-black/60 z-[9999] flex items-center justify-center p-4';
    modal.setAttribute('aria-label', 'Version history');
    modal.innerHTML = `
        <div class="bg-white rounded-2xl shadow-xl w-full max-w-lg mx-auto">
            <div class="bg-gradient-to-r from-slate-700 to-slate-900 text-white px-5 py-4 rounded-t-2xl flex items-center justify-between">
                <div class="flex items-center gap-2"><i data-lucide="history" class="w-5 h-5"></i><span class="font-bold">Version History</span></div>
                <button aria-label="Close" onclick="document.getElementById('snapshots-modal').remove()" class="p-1.5 hover:bg-white/20 rounded-lg"><i data-lucide="x" class="w-4 h-4"></i></button>
            </div>
            <div class="p-5">
                <div class="flex justify-between items-center mb-4">
                    <p class="text-xs text-slate-500">${snaps.length} saved snapshot${snaps.length!==1?'s':''} (max 10 stored)</p>
                    <button onclick="window.takeProjectSnapshot(); window.showSnapshotHistory();" class="bg-slate-800 text-white px-3 py-1.5 rounded text-xs font-bold flex items-center gap-1 hover:bg-slate-700"><i data-lucide="camera" class="w-3 h-3"></i> Save Now</button>
                </div>
                ${snaps.length === 0 ? '<p class="text-xs text-slate-400 italic text-center py-6">No snapshots yet. Save a snapshot before making major changes to preserve a restore point.</p>' :
                `<div class="space-y-2 max-h-[50vh] overflow-y-auto">${[...snaps].reverse().map((snap, ri) => {
                    const actualIdx = snaps.length - 1 - ri;
                    const ts = new Date(snap.timestamp).toLocaleString('en-GB', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' });
                    return `<div class="border border-slate-200 rounded-lg p-3 flex items-center justify-between gap-2">
                        <div class="flex-1"><div class="font-bold text-sm text-slate-800">${escapeHtml(snap.label)}</div><div class="text-xs text-slate-400">${ts}</div></div>
                        <div class="flex gap-2">
                            <button onclick="window.restoreSnapshot(${actualIdx})" class="text-xs bg-amber-100 text-amber-700 px-2 py-1 rounded hover:bg-amber-200 font-bold">Restore</button>
                            <button aria-label="Delete snapshot: ${escapeHtml(snap.label)}" title="Delete" onclick="window.deleteSnapshot(${actualIdx})" class="text-red-400 hover:text-red-600 p-1"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                        </div>
                    </div>`;
                }).join('')}</div>`}
            </div>
        </div>
    `;
    document.body.appendChild(modal);
    if (typeof lucide !== 'undefined') lucide.createIcons();
};
window.restoreSnapshot = function(idx) {
    const d = state.projectData; if (!d?.snapshots?.[idx]) return;
    window.showConfirmDialog('Restore snapshot "' + d.snapshots[idx].label + '"? This will overwrite your current checklist, PDSA cycles, change ideas, and chart data.', () => {
        const snap = d.snapshots[idx].data;
        if (snap.checklist) d.checklist = JSON.parse(JSON.stringify(snap.checklist));
        if (snap.changeIdeas) d.changeIdeas = JSON.parse(JSON.stringify(snap.changeIdeas));
        if (snap.pdsa) d.pdsa = JSON.parse(JSON.stringify(snap.pdsa));
        if (Array.isArray(snap.measures) && snap.measures.length > 0) {
            // Newer snapshot: restore ALL measures, not just the active one.
            d.measures = JSON.parse(JSON.stringify(snap.measures));
            d.activeMeasureId = snap.activeMeasureId && d.measures.some(m => m.id === snap.activeMeasureId)
                ? snap.activeMeasureId : d.measures[0].id;
            const active = d.measures.find(m => m.id === d.activeMeasureId) || d.measures[0];
            d.chartData = active.chartData;
            d.chartSettings = active.chartSettings;
        } else if (snap.chartData) {
            // Older snapshot taken before multi-measure existed: restore into
            // the currently active measure only, keeping references in sync.
            d.chartData = JSON.parse(JSON.stringify(snap.chartData));
            if (Array.isArray(d.measures) && d.measures.length > 0) {
                const active = d.measures.find(m => m.id === d.activeMeasureId) || d.measures[0];
                active.chartData = d.chartData;
            }
        }
        if (window.saveData) window.saveData();
        document.getElementById('snapshots-modal')?.remove();
        if (window.R?.renderAll) window.R.renderAll('dashboard');
        showToast('Snapshot restored', 'success');
    }, 'Restore', 'Restore Snapshot');
};
window.deleteSnapshot = function(idx) {
    const d = state.projectData; if (!d?.snapshots) return;
    d.snapshots.splice(idx, 1);
    if (window.saveData) window.saveData();
    window.showSnapshotHistory();
};

// ─── SWOT / PEST helpers ──────────────────────────────────────────────────────
window.saveSWOTField = function(field, value) {
    const d = state.projectData; if (!d) return;
    if (!d.checklist.swot) d.checklist.swot = {};
    d.checklist.swot[field] = value; if (window.saveData) window.saveData();
};
window.savePESTField = function(field, value) {
    const d = state.projectData; if (!d) return;
    if (!d.checklist.pest) d.checklist.pest = {};
    d.checklist.pest[field] = value; if (window.saveData) window.saveData();
};
window.setSWOTMode = function(mode) {
    const d = state.projectData; if (!d) return;
    if (!d.checklist) d.checklist = {};
    d.checklist.swotMode = mode;
    window.saveViewChoice();
    // Show the chosen grid and restyle the two buttons in place.
    document.getElementById('swot-grid')?.classList.toggle('hidden', mode !== 'swot');
    document.getElementById('pest-grid')?.classList.toggle('hidden', mode !== 'pest');
    document.querySelectorAll('button[onclick^="window.setSWOTMode"]').forEach(btn => {
        const on = btn.getAttribute('onclick').includes(`'${mode}'`);
        btn.classList.toggle('bg-indigo-600', on); btn.classList.toggle('text-white', on); btn.classList.toggle('border-indigo-600', on);
        btn.classList.toggle('bg-white', !on); btn.classList.toggle('text-slate-600', !on); btn.classList.toggle('border-slate-300', !on);
    });
};
window.toggleSWOTPESTPanel = function() {
    const content = document.getElementById('swot-pest-body');
    const chevron = document.getElementById('swot-chevron');
    const d = state.projectData;
    if (content) {
        content.classList.toggle('hidden');
        const open = !content.classList.contains('hidden');
        if (d) { if (!d.checklist) d.checklist = {}; d.checklist.swotOpen = open; window.saveViewChoice(); }
        if (chevron) chevron.style.transform = open ? 'rotate(180deg)' : '';
    }
};
// ─── FMEA helpers ────────────────────────────────────────────────────────────
window.addFMEARow = function() {
    const d = state.projectData; if (!d) return;
    if (!Array.isArray(d.fmea)) d.fmea = [];
    d.fmea.push({ step:'', failureMode:'', effect:'', likelihood:1, severity:1, detectability:1, mitigation:'' });
    if (window.saveData) window.saveData();
    if (window.R?.renderChecklist) window.R.renderChecklist();
};
window.deleteFMEARow = function(idx) {
    const d = state.projectData; if (!d?.fmea) return;
    const remove = () => {
        d.fmea.splice(idx, 1);
        if (window.saveData) window.saveData();
        if (window.R?.renderChecklist) window.R.renderChecklist();
    };
    const row = d.fmea[idx] || {};
    if (!(row.step || row.failureMode || row.effect || row.mitigation)) { remove(); return; }   // an empty row needs no question
    showConfirmDialog(`Remove this risk?\n\n${row.failureMode || row.step || 'Untitled'}`, remove, 'Remove', 'Remove risk');
};
window.updateFMEARow = function(idx, field, value) {
    const d = state.projectData; if (!d?.fmea?.[idx]) return;
    if (['likelihood','severity','detectability'].includes(field)) {
        // Scores run 1 to 5: keep a typed 0, 9 or blank inside the scale.
        const n = Math.min(5, Math.max(1, Math.round(Number(value)) || 1));
        const row = d.fmea[idx];
        row[field] = n;
        // Update this row in place (a full redraw would drop the cursor while
        // tabbing along the scores), so the RPN and its colour follow at once.
        const tr = document.querySelector(`#fmea-body tr:nth-child(${idx + 1})`);
        const input = tr?.querySelector(`input[data-fmea="${field}"]`);
        if (input && String(input.value) !== String(n)) input.value = n;
        const badge = tr?.querySelector('.rpn-badge');
        if (badge) {
            const rpn = (parseInt(row.likelihood) || 1) * (parseInt(row.severity) || 1) * (parseInt(row.detectability) || 1);
            badge.textContent = rpn;
            badge.className = 'rpn-badge px-2 py-1 rounded ' + (rpn >= 50 ? 'bg-red-100 text-red-700 font-bold' : rpn >= 20 ? 'bg-amber-100 text-amber-700 font-bold' : 'bg-green-100 text-green-700 font-bold');
        }
        if (window.saveData) window.saveData();
        return;
    }
    d.fmea[idx][field] = value;
    if (window.saveData) window.saveData();
};
// Spread planner helper
window.saveSpreadField = function(field, value) {
    const d = state.projectData; if (!d) return;
    if (!d.checklist.spreadPlan) d.checklist.spreadPlan = {};
    d.checklist.spreadPlan[field] = value; if (window.saveData) window.saveData();
};

// "Don't show on startup" for the Quick Guide. Saved in this browser
// (qip_howto_seen) and, when signed in, on the account (qipUsers/{uid}
// howtoDismissed) so the choice follows the person to other browsers.
// When signed in the account wins; this browser's copy is the fallback
// for demo mode, offline, or a failed read.
const HOWTO_SEEN_KEY = 'qip_howto_seen';
// The sign-in profile save. Reading the profile while that write is still
// pending returns only the fields being written, so wait for it first.
let profileSaved = Promise.resolve();

function canSaveHowtoToAccount() {
    return !!(db && state.currentUser && !state.isDemoMode && state.currentUser.uid !== 'demo');
}

function saveHowtoDismissed(dismissed) {
    if (dismissed) safeStorage.set(HOWTO_SEEN_KEY, '1');
    else safeStorage.remove(HOWTO_SEEN_KEY);
    if (!canSaveHowtoToAccount()) return;
    setDoc(doc(db, 'qipUsers', state.currentUser.uid), { howtoDismissed: dismissed }, { merge: true })
        .catch(e => console.warn('[QuickGuide] could not save to account:', e));
}

// Opens the Quick Guide on startup unless the person has turned it off.
async function maybeAutoShowHowTo() {
    if (window._howtoAutoShown) return;
    window._howtoAutoShown = true;
    // The account's choice can take seconds to arrive. If the person has begun
    // something by then, the guide must not open on top of it; it waits for
    // their next visit (and is always behind the "?" button).
    let busy = false;
    const markBusy = () => { busy = true; };
    ['pointerdown', 'keydown'].forEach(t => document.addEventListener(t, markBusy, { capture: true, once: true }));
    const dialogOpen = () => [...document.querySelectorAll('div.fixed.inset-0')]
        .some(el => el.id !== 'loading-overlay' && el.id !== 'howto-modal' && el.offsetWidth > 0);
    const seenHere = !!safeStorage.get(HOWTO_SEEN_KEY);
    let dismissed = seenHere;
    if (canSaveHowtoToAccount()) {
        try {
            await profileSaved;
            const snap = await getDoc(doc(db, 'qipUsers', state.currentUser.uid));
            const saved = snap.exists() ? snap.data().howtoDismissed : undefined;
            if (typeof saved === 'boolean') {
                dismissed = saved;
                if (saved) safeStorage.set(HOWTO_SEEN_KEY, '1');
                else safeStorage.remove(HOWTO_SEEN_KEY);
            } else if (seenHere) {
                // Ticked in this browser before the choice was saved to accounts
                saveHowtoDismissed(true);
            }
        } catch (e) {
            console.warn('[QuickGuide] could not read account setting, using this browser\'s:', e);
        }
    }
    if (!dismissed) setTimeout(() => { if (!busy && !dialogOpen()) window.showHowTo(); }, 800);
}

window.showHowTo = function() {
    const m = document.getElementById('howto-modal');
    if (!m) return;
    // Reflect the current choice, so unticking it turns the guide back on
    const cb = document.getElementById('howto-dont-show');
    if (cb) {
        cb.checked = !!safeStorage.get(HOWTO_SEEN_KEY);
        cb.dataset.wasChecked = cb.checked ? '1' : '';
    }
    m.classList.remove('hidden');
    m.classList.add('flex');
    if (typeof lucide !== 'undefined') lucide.createIcons();
};

window.howtoNav = function(view) {
    window.closeHowTo();
    if (state.projectData) {
        window.router(view);
    } else if (state.isDemoMode && typeof window.openDemoProject === 'function') {
        // In demo mode, open the worked example so the card leads somewhere
        window.openDemoProject();
        setTimeout(() => { if (state.projectData) window.router(view); }, 400);
    } else {
        if (state._ownProjectCount === 0) window.createNewProject();
        else showToast('Open one of your projects first, then this takes you straight to that section.', 'info');
    }
};

window.closeHowTo = function() {
    const m = document.getElementById('howto-modal');
    if (m) { m.classList.add('hidden'); m.classList.remove('flex'); }
    const cb = document.getElementById('howto-dont-show');
    if (cb && cb.checked !== !!cb.dataset.wasChecked) {
        saveHowtoDismissed(cb.checked);
        cb.dataset.wasChecked = cb.checked ? '1' : '';
    }
};

window.returnToProjects = () => {
    leaveProjectContext();
    window.switchToOwnProjects();

    if (state.isMasterAdmin) {
        loadMasterAdminDashboard();
    } else {
        loadProjectList();
    }
};

// Saves a project as a JSON backup that "Import Backup" / "Restore From
// Backup" can read back. Returns the file name.
function downloadProjectBackup(data) {
    const date = todayLocalIso();
    const filename = `${exportFileName(data.meta && data.meta.title, 'backup')}_${date}.json`;
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return filename;
}

window.exportProjectToFile = function() {
    if (!state.projectData) { showToast("No data to export", "error"); return; }
    downloadProjectBackup(state.projectData);
    showToast("Project saved to Downloads", "success");
}

// 'new' (from the project list) creates a new project from the file;
// 'replace' (from the Export Centre) overwrites the open project after a confirm.
let importMode = 'new';
window.triggerImportProject = function(mode = 'new') {
    if (mode === 'replace' && (!state.projectData || !state.currentProjectId || state.isReadOnly || state.isDemoMode)) {
        showToast("Open one of your own projects to restore it from a backup.", "error");
        return;
    }
    importMode = mode;
    document.getElementById('project-upload-input').click();
}

window.importProjectFromFile = async function(input) {
    const file = input.files[0];
    if (!file) return;
    input.value = '';

    let json;
    try {
        const text = await file.text();
        json = JSON.parse(text);
        if (!json || typeof json !== 'object' || !json.meta || !json.checklist) throw new Error('Invalid QIP file — missing meta or checklist');
    } catch (err) {
        console.error(err);
        showToast('This is not a QIP Assist backup file, so nothing was imported.', 'error');
        return;
    }
    if (!state.currentUser || !db) { showToast('Sign in to import a project.', 'error'); return; }

    if (importMode === 'replace') {
        const ownerUid = state.currentUser.uid;
        const projectId = state.currentProjectId;
        if (!projectId || state.isReadOnly) return;
        const title = state.projectData?.meta?.title || 'this project';
        window.showConfirmDialog(
            `Replace everything in "${title}" with the contents of ${file.name}? This overwrites the current version. Export a backup first if you might want it back.`,
            async () => {
                // Keep who has access to this project, whatever the file says.
                keepAccessFields(state.projectData, json);
                // ...and the sign-off as it stands now, not the one in the file.
                keepSupervisorFields(state.projectData, json);
                const data = normaliseProjectData(json);
                try {
                    // The sign-off fields must go back exactly as the database
                    // holds them (present, blank or absent): the owner may not
                    // change them, and the copy on screen has blanks filled in
                    // for fields the saved project never had (an imported
                    // project has none), which the database refused.
                    const saved = await getDoc(doc(db, `users/${ownerUid}/projects`, projectId));
                    const savedAssessment = (saved.exists() && saved.data().assessment && typeof saved.data().assessment === 'object') ? saved.data().assessment : {};
                    const toWrite = JSON.parse(JSON.stringify(data));
                    if (!toWrite.assessment || typeof toWrite.assessment !== 'object') toWrite.assessment = {};
                    SUPERVISOR_ASSESSMENT_FIELDS.forEach(k => {
                        if (savedAssessment[k] !== undefined) toWrite.assessment[k] = savedAssessment[k]; else delete toWrite.assessment[k];
                    });
                    // A full write (not a merge), so fields removed in the file are removed here too.
                    await setDoc(doc(db, `users/${ownerUid}/projects`, projectId), toWrite);
                    state.projectData = data;
                    setServerBase(data);
                    resetHistory(state.projectData);
                    const header = document.getElementById('project-header-title');
                    if (header) header.textContent = data.meta?.title || 'QIP';
                    window.router('dashboard');
                    showToast('Project restored from backup', 'success');
                } catch (err) {
                    console.error('Restore failed', err);
                    showToast('Could not restore from the backup, so nothing was changed. Check your connection and try again.', 'error');
                }
            },
            'Replace Project', 'Restore From Backup'
        );
        return;
    }

    // New project from the file. Access lists and sign-off belong to the original
    // project, so they are not copied: re-add supervisors/leads in Settings.
    delete json.supervisors;
    delete json.qipLeads;
    delete json.reviewRequest;
    delete json.sharing; // a new project's share link always starts switched off
    if (json.assessment && typeof json.assessment === 'object') {
        SUPERVISOR_ASSESSMENT_FIELDS.forEach(k => delete json.assessment[k]);
    }
    // Say on the card that this is an imported copy (two imports of one file
    // used to look identical), and put it in this account's name.
    if (!json.meta || typeof json.meta !== 'object') json.meta = {};
    json.meta.importedAt = new Date().toISOString();
    let sameTitle = false;
    try {
        const mine = await getDocs(collection(db, `users/${state.currentUser.uid}/projects`));
        mine.forEach(d => { if ((((d.data() || {}).meta || {}).title || '') === (json.meta.title || '')) sameTitle = true; });
    } catch (e) { /* offline or refused: import without the mark */ }
    if (sameTitle) json.meta.title = `${json.meta.title || 'Untitled QIP'} (imported ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })})`;
    if (json.meta.owner !== undefined) json.meta.owner = state.currentUser.displayName || state.currentUser.email || json.meta.owner;
    try {
        const docRef = await addDoc(collection(db, `users/${state.currentUser.uid}/projects`), JSON.parse(JSON.stringify(json)));
        showToast('Project imported. Add your supervisor and QIP Lead again in Settings → Project access.', 'success');
        window.openProject(docRef.id);
    } catch (err) {
        showToast('Import failed: ' + err.message, 'error');
    }
}

window.openGlobalSettings = () => {
    const el = document.getElementById('settings-ai-key');
    if (el) el.value = state.aiKey || '';
    // Hide roles section for demo mode / admin
    const rolesSection = document.getElementById('settings-roles-section');
    if (rolesSection) {
        rolesSection.classList.toggle('hidden', state.isDemoMode || state.isMasterAdmin || !state.currentUser);
    }
    // Show project access section when a project is loaded and user is not admin
    const accessSection = document.getElementById('project-access-section');
    if (accessSection) {
        const show = !state.isMasterAdmin && !state.isDemoMode && state.currentUser && state.currentProjectId;
        accessSection.classList.toggle('hidden', !show);
        if (show) loadProjectAccessIntoSettings();
    }
    document.getElementById('project-access-admin-note')?.classList.toggle('hidden', !(state.isMasterAdmin && state.currentUser));
    const modal = document.getElementById('global-settings-modal');
    if (modal) modal.classList.remove('hidden');
    // Load current roles for logged-in normal users
    if (state.currentUser && !state.isDemoMode && !state.isMasterAdmin) {
        loadRolesIntoSettings();
    }
};

window.saveGlobalSettings = () => {
    const key = document.getElementById('settings-ai-key').value.trim();
    const had = !!state.aiKey;
    state.aiKey = key;
    markAIState();
    if(key) {
        safeStorage.set('rcem_qip_ai_key', key);
        showToast("Settings saved. AI features enabled.", "success");
    } else {
        safeStorage.remove('rcem_qip_ai_key');
        showToast(had ? "Settings saved. AI help is off." : "Settings saved.", had ? "info" : "success");
    }
    document.getElementById('global-settings-modal').classList.add('hidden');
    
    let currentView = document.querySelector('.view-section:not(.hidden)');
    if (currentView) {
        let viewName = currentView.id.replace('view-', '');
        window.router(viewName);
    }
};

window.togglePassword = (btn) => {
    const input = document.getElementById(btn.dataset.shows);
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(show));
    btn.textContent = btn.textContent.trim().replace(/^(Show|Hide)/, show ? 'Hide' : 'Show');
};

window.toggleKeyVis = () => {
    const input = document.getElementById('settings-ai-key');
    if(input) input.type = input.type === 'password' ? 'text' : 'password';
};

window.hasAI = () => !!state.aiKey;
// Greys out the always-visible AI buttons (class ai-optional) until a key is set.
const markAIState = () => document.body.classList.toggle('no-ai-key', !state.aiKey);
markAIState();

// Shared by the AI helpers: sets a button's busy label and always restores it.
async function withAIButton(btnId, busyLabel, idleHTML, fn) {
    const btn = btnId ? document.getElementById(btnId) : null;
    if (btn) { btn.disabled = true; btn.innerHTML = `<i data-lucide="loader-2" class="w-3 h-3 animate-spin"></i> ${busyLabel}`; }
    if (typeof lucide !== 'undefined') lucide.createIcons();
    try { return await fn(); }
    finally {
        const b = btnId ? document.getElementById(btnId) : null; // may have been re-rendered
        if (b) { b.disabled = false; b.innerHTML = idleHTML; }
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }
}

// Asks before AI text replaces something the user has already written.
function confirmAIReplace(hasExisting, what, apply) {
    if (!hasExisting) { apply(); return; }
    window.showConfirmDialog(`Replace your current ${what} with the AI suggestion? You can press Undo afterwards if you change your mind.`, apply, 'Replace', 'Use AI suggestion?');
}

const aiStrings = (v, max) => Array.isArray(v)
    ? v.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim()).slice(0, max)
    : [];

window.aiRefineAim = async () => {
    if (!state.projectData || state.isReadOnly) return;
    const d = state.projectData.checklist || (state.projectData.checklist = {});
    if (!d.problem_desc && !d.aim) { showToast("Enter a problem or draft aim first", "error"); return; }
    await withAIButton('btn-ai-aim', 'Refining...', `<i data-lucide="sparkles" class="w-3 h-3"></i> Refine Aim`, async () => {
        const prompt = `
        Context: Quality Improvement in Emergency Medicine.
        Problem: "${d.problem_desc || 'Not defined'}"
        Draft Aim: "${d.aim || 'Not defined'}"
        Task: Rewrite the aim to be strictly SMART (Specific, Measurable, Achievable, Relevant, Time-bound).
        Keep any numbers, dates and targets the user has given; do not invent new baseline figures.
        Keep it under 35 words. Return ONLY the aim statement text, no quotes.
    `;
        const result = await callAI(prompt);
        const aim = typeof result === 'string' ? result.trim().replace(/^["“]|["”]$/g, '') : '';
        if (!aim) return;
        confirmAIReplace(!!(d.aim || '').trim(), 'aim', () => {
            state.projectData.checklist.aim = aim;
            window.saveData();
            R.renderChecklist();
            showToast("Aim refined by AI — check it still says what you mean", "success");
        });
    });
};

window.aiSuggestDrivers = async () => {
    if (!state.projectData || state.isReadOnly) return;
    const d = state.projectData.checklist || {};
    if (!d.aim) { showToast("Define an Aim first", "error"); return; }
    await withAIButton('btn-ai-driver', 'Generating...', `<i data-lucide="sparkles" class="w-3 h-3"></i> Auto-Generate`, async () => {
        const prompt = `
        The QIP Aim is: "${d.aim}".
        Problem Context: "${d.problem_desc || 'Not defined'}".
        Task: Generate a Driver Diagram structure in JSON format.
        Schema: { "primary": ["string"], "secondary": ["string"], "changes": ["string"] }
        Requirements: 3-4 Primary Drivers, 4-6 Secondary Drivers, 5-8 Specific Change Ideas.
    `;
        const result = await callAI(prompt, true);
        const drivers = {
            primary: aiStrings(result?.primary, 8),
            secondary: aiStrings(result?.secondary, 12),
            changes: aiStrings(result?.changes, 15)
        };
        if (!drivers.primary.length) { if (result) showToast("The AI reply wasn't a usable driver diagram — please try again.", "error"); return; }
        const cur = state.projectData.drivers || {};
        const hasExisting = ['primary', 'secondary', 'changes'].some(k => (cur[k] || []).length);
        confirmAIReplace(hasExisting, 'driver diagram', () => {
            state.projectData.drivers = drivers;
            window.saveData();
            window.renderTools();
            showToast("Driver Diagram generated — edit it to fit your department", "success");
        });
    });
};

window.aiGeneratePDSA = async () => {
    if (!state.projectData || state.isReadOnly) return;
    const titleEl = document.getElementById('ci-new-title');
    const descEl = document.getElementById('ci-new-desc');
    if (!titleEl || !descEl) return;
    const title = titleEl.value.trim();
    if (!title) { showToast("Enter a title for the change idea first", "error"); titleEl.focus(); return; }
    const d = state.projectData.checklist || {};
    await withAIButton('btn-ai-pdsa', 'Drafting...', `<i data-lucide="sparkles" class="w-4 h-4"></i> AI Draft Idea`, async () => {
        const prompt = `
        Project Aim: "${d.aim || 'Not defined'}".
        Change idea: "${title}".
        Task: Describe this change idea for a PDSA-tested QI project, and plan a small first test of it.
        Return JSON format: { "description": "What the change is and why it should help (2 sentences)", "firstTest": "Who, where, when and how big the first small test is (1-2 sentences)", "prediction": "What we predict will happen, stated so the data can prove it right or wrong (1 sentence)" }
    `;
        const result = await callAI(prompt, true);
        const parts = result && typeof result === 'object'
            ? [result.description, result.firstTest && `First test: ${result.firstTest}`, result.prediction && `Prediction: ${result.prediction}`].filter(x => typeof x === 'string' && x.trim())
            : [];
        if (!parts.length) { if (result) showToast("The AI reply wasn't usable — please try again.", "error"); return; }
        const text = parts.join('\n\n');
        const el = document.getElementById('ci-new-desc');
        if (!el) return;
        confirmAIReplace(!!el.value.trim(), 'description', () => {
            el.value = text;
            showToast("Idea drafted — review it, then press Add Change Idea", "success");
        });
    });
};

window.aiAnalyseChart = async () => {
    if (!state.projectData || state.isReadOnly) return;
    const pts = (state.projectData.chartData || [])
        .filter(p => p && p.date && p.value !== '' && p.value !== null && !isNaN(Number(p.value)))
        .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    if (pts.length < 5) { showToast("Need at least 5 data points", "error"); return; }
    await withAIButton('btn-ai-chart', 'Analysing...', `<i data-lucide="sparkles" class="w-3 h-3"></i> AI Analyse`, async () => {
        // Give the AI the app's own run-chart analysis so its narrative matches the chart.
        const values = pts.map(p => Number(p.value));
        const base = chooseBaseline(pts, state.projectData.pdsa);
        const med = median(base.values);
        const sig = runChartSignals(values, med);
        const measures = state.projectData.measures || [];
        const measure = measures.find(m => m.chartData === state.projectData.chartData) || measures[0] || {};
        const dataStr = pts.map(p => `${p.date}:${p.value}${p.grade ? ` (${p.grade})` : ''}`).join(', ');
        const prompt = `
        Aim: "${state.projectData.checklist?.aim || 'Not defined'}".
        Measure: "${measure.name || state.projectData.checklist?.outcome_measure || 'Not stated'}"${measure.unit ? `, unit ${measure.unit}` : ''}. Work out from the aim whether higher or lower values are better.
        Data (Date:Value (phase)): [${dataStr}].
        The app's run chart analysis (use these facts; do not recalculate or contradict them):
        - Baseline median: ${med === null ? 'not available' : med} (from ${base.count} baseline points).
        - Shift (6+ consecutive points one side of the median): ${sig.shift ? 'present' : 'none'}.
        - Trend (5+ consecutive points rising or falling): ${sig.trend ? 'present' : 'none'}.
        - Possible astronomical point: ${sig.astronomical ? 'present' : 'none'}.
        Task: Write a short paragraph for the "Results" section describing what the run chart shows, using only the facts above.
        Say whether there is evidence of improvement (a non-random signal in the right direction), and if not, say so plainly.
    `;
        const result = await callAI(prompt);
        const text = typeof result === 'string' ? result.trim() : '';
        if (!text) return;
        const box = document.getElementById('results-text');
        confirmAIReplace(!!(state.projectData.checklist?.results_analysis || '').trim(), 'results text', () => {
            if (box) box.value = text;
            window.saveResults(text);
            showToast("Analysis added — check it against your chart", "success");
        });
    });
};

window.aiSuggestEvidence = async () => {
    if (!state.projectData || state.isReadOnly) return;
    const d = state.projectData.checklist || (state.projectData.checklist = {});
    if (!d.problem_desc && !d.aim) { showToast("Define a problem or aim first", "error"); return; }
    const prompt = `
        Context: Quality Improvement in UK Emergency Medicine.
        Problem: "${d.problem_desc || 'Not defined'}"
        Aim: "${d.aim || 'Not defined'}"
        Task: Suggest the kinds of evidence, guidelines and standards this QIP should draw on
        (e.g. relevant NICE guidance, RCEM standards or best practice guidance, CQC expectations, published research).
        Only name a specific guideline or paper if you are confident it exists; never invent titles, authors, years or numbers.
        Where unsure, describe what to search for instead.
        Format as a brief paragraph suitable for a literature review section. Keep under 150 words.
    `;
    const result = await callAI(prompt);
    const text = typeof result === 'string' ? result.trim() : '';
    if (!text) return;
    const existing = d.lit_review || '';
    const block = '[AI suggestions — check every source exists and says this before citing it]\n' + text;
    state.projectData.checklist.lit_review = existing ? existing + '\n\n' + block : block;
    window.saveData();
    R.renderChecklist();
    showToast("Evidence suggestions added — verify each source before citing", "success");
};

window.exportPPTX = exportPPTX;
window.printPoster = printPoster;
window.printPosterOnly = printPosterOnly;
window.openPortfolioExport = R.openPortfolioExport;
window.exportToKaizen = exportToKaizen;

window.addDataPoint = addDataPoint;
window.deleteDataPoint = deleteDataPoint;
window.downloadCSVTemplate = downloadCSVTemplate;
window.importCSV = importCSV;
window.zoomIn = zoomIn;
window.zoomOut = zoomOut;
window.resetZoom = resetZoom;
window.renderDataView = R.renderDataView;
window.renderChart = renderChart;

window.setChartMode = setChartMode;
window.updateChartEducation = updateChartEducation;
window.openChartSettings = openChartSettings;
window.saveChartSettings = saveChartSettings;
window.copyChartImage = copyChartImage;
window.downloadChartPNG = downloadChartPNG;
window.exportGanttPNG = exportGanttPNG;
window.exportGanttPDF = exportGanttPDF;
window.exportDiagramPNG = exportDiagramPNG;
window.exportDiagramSVG = exportDiagramSVG;
window.exportStakeholderPNG = exportStakeholderPNG;
window.renderFullViewChart = renderFullViewChart;

window.setToolMode = setToolMode;
window.toggleToolList = R.toggleToolList;
window.toggleToolHelp = toggleToolHelp;
window.resetProcess = resetProcess;
window.updateFishCat = R.updateFishCat;
window.updateFishCause = R.updateFishCause;
window.addFishCause = R.addFishCause;
window.removeFishCause = R.removeFishCause;
window.renderTools = renderTools;

// The small status beside the project title: "Saving…", "Saved" or "Offline".
// On a phone only the icon shows (the words are hidden below 640px).
function setSaveStatus(kind) {
    const s = document.getElementById('save-status');
    if (!s || state.isDemoMode || state.isReadOnly) return;
    const looks = {
        saving:  ['loader', 'Saving…', 'text-slate-500', 'Saving your changes'],
        saved:   ['check-circle', 'Saved', 'text-emerald-600', 'All changes saved'],
        offline: ['cloud-off', 'Offline: kept on this device', 'text-amber-600', 'You are offline. Changes are kept on this device and sent when you reconnect.'],
        unstored: ['alert-triangle', 'Offline: keep this page open', 'text-red-600', 'You are offline and this device\'s storage is full. Your latest changes are lost if this page is closed before you reconnect.']
    };
    if (kind === 'offline' && unstoredLists.size) kind = 'unstored';
    const [icon, words, colour, label] = looks[kind] || looks.saved;
    window._saveStatusKind = kind;
    s.innerHTML = `<i data-lucide="${icon}" class="w-4 h-4" aria-hidden="true"></i><span class="hidden sm:inline">${words}</span>`;
    s.setAttribute('title', label);
    s.setAttribute('aria-label', label);
    // Screen readers hear the state once, when it changes, on any screen size.
    // The visible line is not a live region: it changes every minute ("Saved
    // 3m ago") and its words are hidden on phones (25 Dec 2026 review, E5).
    const sr = document.getElementById('save-status-sr');
    if (sr && sr.dataset.kind !== kind) { sr.dataset.kind = kind; sr.textContent = label; }
    s.classList.remove('opacity-0', 'text-slate-400', 'text-slate-500', 'text-emerald-600', 'text-amber-600', 'text-red-600');
    s.classList.add(colour);
    if (typeof lucide !== 'undefined') lucide.createIcons();
}
window.setSaveStatus = setSaveStatus;
// A save is waiting or on its way: say so, or say it is being kept offline.
function markSavePending() { setSaveStatus(navigator.onLine === false ? 'offline' : 'saving'); }
window.addEventListener('offline', () => { if (window._saveStatusKind) setSaveStatus('offline'); });

// Debounced save — fires 1.5s after last keystroke to reduce Firestore writes
let _saveDebounceTimer = null;
window.saveDataDebounced = function() {
    clearTimeout(_saveDebounceTimer);
    markSavePending();
    _saveDebounceTimer = setTimeout(() => { _saveDebounceTimer = null; window.saveData(); }, 1500);
};

// Saving while typing. Most text boxes save through an inline "onchange",
// which the browser only fires when the cursor leaves the box. Someone who
// types a paragraph and then locks the phone, refreshes or has the tab dropped
// lost it all. So: two seconds after the last keystroke in such a box, and
// whenever the page is hidden, the box's own save is run with the cursor still
// in it. Number and date boxes are left alone (a half-typed number is not a
// value), as are file pickers and tick boxes.
const TYPING_SAVE_MS = 2000;
let _typingTimer = null, _typingEl = null;
let _heldRetryTimer = null;
let _savesInFlight = 0; // saves sent to the database and not yet confirmed
function isTypedSaveField(t) {
    if (!t || !t.matches || !t.matches('textarea[onchange], input[onchange]')) return false;
    if (t.tagName === 'INPUT' && !/^(text|search|email|url|tel|)$/.test(t.getAttribute('type') || '')) return false;
    return !t.readOnly && !t.disabled;
}
function commitTypedField(el) {
    if (!el || !el.isConnected || typeof el.onchange !== 'function') return;
    if (!state.projectData || state.isReadOnly || state.isDemoMode) return;
    if (el._typedCommitted === el.value) return;
    el._typedCommitted = el.value;
    const focused = document.activeElement === el;
    const key = el.getAttribute('onchange');
    let caret = null;
    try { caret = [el.selectionStart, el.selectionEnd]; } catch (e) { /* not a text box */ }
    try { el.onchange.call(el, new Event('change')); } catch (e) { console.error('Typing save failed', e); }
    // If saving redrew this part of the page, put the cursor back where it was.
    if (focused && !el.isConnected) {
        const again = [...document.querySelectorAll('textarea[onchange], input[onchange]')].find(x => x.getAttribute('onchange') === key);
        if (again) {
            again.focus({ preventScroll: true });
            again._typedCommitted = again.value;
            try { if (caret) again.setSelectionRange(caret[0], caret[1]); } catch (e) { /* ignore */ }
        }
    }
}
function commitTypingNow() {
    clearTimeout(_typingTimer); _typingTimer = null;
    const el = _typingEl; _typingEl = null;
    if (el) commitTypedField(el);
}
document.addEventListener('input', (e) => {
    const t = e.target;
    if (!isTypedSaveField(t) || !state.projectData || state.isReadOnly || state.isDemoMode) return;
    if (_typingEl && _typingEl !== t) commitTypedField(_typingEl);
    _typingEl = t;
    markSavePending();
    clearTimeout(_typingTimer);
    _typingTimer = setTimeout(commitTypingNow, TYPING_SAVE_MS);
});
// Leaving the box fires the browser's own "change", so nothing is left waiting.
document.addEventListener('change', (e) => {
    if (e.target === _typingEl && e.isTrusted) { e.target._typedCommitted = e.target.value; clearTimeout(_typingTimer); _typingTimer = null; _typingEl = null; }
}, true);

// Sends a waiting debounced save straight away — used when leaving a project
// or hiding the page, so an edit made in the last 1.5 s is not dropped. Text
// still being typed is committed first.
function flushPendingSave() {
    commitTypingNow();
    if (!_saveDebounceTimer) return;
    clearTimeout(_saveDebounceTimer);
    _saveDebounceTimer = null;
    if (state.projectData && !state.isReadOnly) window.saveData();
}
window.flushPendingSave = flushPendingSave;
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushPendingSave(); });
window.addEventListener('pagehide', flushPendingSave);
// Reload or close while a save is still waiting: send it, and let the browser
// ask before leaving (it only asks when something really is unsaved).
window.addEventListener('beforeunload', (e) => {
    const waiting = !!(_typingEl && _typingEl.isConnected && _typingEl._typedCommitted !== _typingEl.value) || !!_saveDebounceTimer
        || (_savesInFlight > 0 && navigator.onLine !== false);
    flushPendingSave();
    if ((waiting && state.projectData && !state.isReadOnly && !state.isDemoMode && state.currentUser) || unstoredLists.size) { e.preventDefault(); e.returnValue = ''; }
});

window.saveChecklist = (key, val) => { 
    if (!state.projectData.checklist) state.projectData.checklist = {};
    state.projectData.checklist[key] = val; 
    window.saveDataDebounced();
};
window.saveChecklistField = window.saveChecklist; 
window.saveSmartAim = R.saveSmartAim; 
window.renderChecklist = R.renderChecklist; 
window.startOnboarding = startOnboarding;

window.openMemberModal = R.openMemberModal;
window.saveMember = () => {
    const name  = document.getElementById('member-name').value.trim();
    const role  = document.getElementById('member-role').value.trim();
    const grade = document.getElementById('member-grade').value.trim();
    const resp  = document.getElementById('member-resp').value.trim();
    const init  = document.getElementById('member-init').value.trim();
    const idxRaw = document.getElementById('member-index').value;
    const editIndex = idxRaw !== '' ? parseInt(idxRaw, 10) : null;

    if (!name) { showToast('Name is required', 'error'); return; }

    if (!state.projectData.teamMembers) state.projectData.teamMembers = [];

    const memberData = {
        name, role, grade, responsibilities: resp,
        initials: init || name.split(' ').map(w => w[0]).join('').substring(0, 3).toUpperCase()
    };

    if (editIndex !== null && state.projectData.teamMembers[editIndex]) {
        // Preserve the original id when editing
        memberData.id = state.projectData.teamMembers[editIndex].id || Date.now().toString();
        state.projectData.teamMembers[editIndex] = memberData;
        showToast('Member updated', 'success');
    } else {
        memberData.id = Date.now().toString();
        state.projectData.teamMembers.push(memberData);
        showToast('Member added', 'success');
    }

    window.saveData();
    document.getElementById('member-modal').classList.add('hidden');
    document.getElementById('member-modal').classList.remove('flex');
    ['member-name','member-role','member-grade','member-resp','member-init','member-index']
        .forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });

    R.renderTeam();
};
window.deleteMember = (index) => {
    window.showConfirmDialog('Remove this team member?', () => {
        state.projectData.teamMembers.splice(index, 1);
        window.saveData();
        R.renderTeam();
        showToast('Member removed', 'info');
    }, 'Remove', 'Remove Team Member');
};
window.addLeadershipLog = R.addLeadershipLog;
window.deleteLeadershipLog = R.deleteLeadershipLog;

window.addStakeholder = R.addStakeholder;
window.updateStake = R.updateStake;
window.removeStake = R.removeStake;
window.editStakeholder = R.editStakeholder;
window.toggleStakeView = R.toggleStakeView;

window.addPDSA = R.addPDSA;
window.updatePDSA = R.updatePDSA;
window.deletePDSA = R.deletePDSA;
window.addChangeIdea = R.addChangeIdea;
window.updateChangeIdea = R.updateChangeIdea;
window.deleteChangeIdea = R.deleteChangeIdea;
window.addCycleToIdea = R.addCycleToIdea;
window.updateCycleInIdea = R.updateCycleInIdea;
window.deleteCycleFromIdea = R.deleteCycleFromIdea;
window.renderAllPDSACycles = R.renderAllPDSACycles;

window.openGanttModal = R.openGanttModal;
window.saveGanttTask = () => {
    if (!state.projectData || state.isReadOnly) return;
    const val = (id) => (document.getElementById(id)?.value || '').trim();
    const name = val('task-name');
    const start = val('task-start');
    const end = val('task-end');
    const type = val('task-type') || 'plan';
    const owner = val('task-owner');
    const milestone = !!document.getElementById('task-milestone')?.checked;
    const dependency = val('task-dep');
    const idxRaw = val('task-index');
    const editIndex = idxRaw !== '' ? parseInt(idxRaw, 10) : null;

    if (!name || !start || !end) { showToast("Please give the task a name, start date and end date", "error"); return; }
    if (end < start) { showToast("The end date is before the start date", "error"); return; }

    if (!Array.isArray(state.projectData.gantt)) state.projectData.gantt = [];
    const gantt = state.projectData.gantt;
    // Older tasks may have no id; give them one so dependencies can point at them.
    gantt.forEach((t, i) => { if (!t.id) t.id = Date.now().toString(36) + i; });

    if (dependency) {
        const depTask = gantt.find(t => t.id === dependency);
        if (depTask && depTask.end && depTask.end > start) {
            showToast(`Task must start after dependency '${depTask.name}' finishes.`, 'error');
            return;
        }
    }

    const existing = editIndex !== null && gantt[editIndex] ? gantt[editIndex] : null;
    const task = { ...(existing || {}), id: existing?.id || Date.now().toString(36), name, start, end, type, owner, milestone, dependency };
    if (existing) gantt[editIndex] = task; else gantt.push(task);

    window.saveData();
    const modal = document.getElementById('task-modal');
    if (modal) { modal.classList.add('hidden'); modal.classList.remove('flex'); }
    ['task-name', 'task-start', 'task-end', 'task-owner', 'task-dep', 'task-index'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    const typeEl = document.getElementById('task-type'); if (typeEl) typeEl.value = 'plan';
    const ms = document.getElementById('task-milestone'); if (ms) ms.checked = false;

    R.renderGantt();
    showToast(existing ? "Task updated" : "Task added", "success");
};
window.deleteGantt = (id) => {
    window.showConfirmDialog('Delete this Gantt task?', () => {
        state.projectData.gantt = state.projectData.gantt.filter(t => t.id !== id);
        window.saveData();
        R.renderGantt();
        showToast('Task deleted', 'info');
    }, 'Delete', 'Delete Task');
};
// Delete from the edit box: the bin in the task list is hidden on a phone.
window.deleteOpenGanttTask = () => {
    const index = parseInt(document.getElementById('task-index')?.value, 10);
    const modal = document.getElementById('task-modal');
    if (modal) { modal.classList.add('hidden'); modal.classList.remove('flex'); }
    if (index >= 0) window.deleteGanttTask(index);
};
window.deleteGanttTask = (index) => {
    window.showConfirmDialog('Delete this Gantt task?', () => {
        state.projectData.gantt.splice(index, 1);
        window.saveData();
        R.renderGantt();
        showToast('Task deleted', 'info');
    }, 'Delete', 'Delete Task');
};

window.switchPublishMode = R.renderPublish;
window.copyReport = R.copyReport;
window.saveResults = (val) => { 
    if(!state.projectData.checklist) state.projectData.checklist = {};
    state.projectData.checklist.results_analysis = val; 
    window.saveData(); 
};
window.calcGreen = R.calcGreen;
window.calcMoney = R.calcMoney;
window.calcTime = R.calcTime;
window.calcEdu = R.calcEdu;
window.showHelp = R.showHelp;
window.startTour = R.startTour;

window.renderSurveys = renderSurveys;
window.renderGantt = R.renderGantt;
window.addSurvey = addSurvey;
window.deleteSurvey = deleteSurvey;
window.importSurveyCSV = importSurveyCSV;
window.updateSurveySummary = updateSurveySummary;
window.updateSurveyTitle = updateSurveyTitle;
window.aiAnalyseSurvey = aiAnalyseSurvey;
window.exportToA3 = exportToA3;

window.saveData = async function(skipHistory = false) {
    // Blanket block on any write while browsing read-only (Lead view, Supervisor
    // "View Full Project", or a public share link). This intentionally also blocks
    // the supervisor's own sign-off actions when isReadOnly is set for browsing —
    // those go through the dedicated window.saveSupervisorAssessment() path instead,
    // which is only reachable from the "Review & Sign Off" entry point.
    if (state.isReadOnly) { revertReadOnlyEdit(); return; }
    
    // skipHistory: not an Undo step (Undo/Redo themselves, view choices, "seen"
    // markers) — move the baseline so a later Undo doesn't quietly revert it.
    const recordHistory = () => {
        if (!skipHistory) pushHistory();
        else if (state.projectData) state._historyBase = JSON.stringify(state.projectData);
    };

    if (state.isDemoMode) { 
        // Once per visit, at the first change: the demo keeps nothing.
        if (!skipHistory && !state._demoEditWarned) {
            state._demoEditWarned = true;
            showToast('Demo: nothing you change here is saved. Create a free account to keep your own project.', 'warning');
        }
        recordHistory();
        let currentView = document.querySelector('.view-section:not(.hidden)');
        if (currentView) {
            let viewName = currentView.id.replace('view-', '');
            if(viewName === 'tools' || viewName === 'data' || viewName === 'dashboard') {
                R.renderAll(viewName);
            }
        }
        return; 
    }

    if (!state.currentProjectId || !state.currentUser) return;
    
    if (!db) {
        showToast("Not connected to the database — your changes are only kept until you close this page.", "warning");
        return;
    }
    
    recordHistory();
    markSavePending();
    _savesInFlight++;
    let outcome = 'failed'; // what the save shortcut reports: 'saved', 'held' (kept on this device) or 'failed'
    
    try {
        const ownerUid = (state.isSupervisorViewing && state.supervisorTargetUid)
            ? state.supervisorTargetUid
            : state.currentUser.uid;
        let listsHeld = false; // lists kept on this device, not yet in the database
        // The owner's save never carries the supervisor's sign-off fields (see
        // withoutSupervisorFields); the merge leaves the saved ones as they are.
        const supervising = !!(state.isSupervisorViewing && state.supervisorTargetUid);
        const ref = doc(db, 'users/' + ownerUid + '/projects', state.currentProjectId);
        // A save can outlast the project being open: on a slow connection the
        // person may be in another project before it finishes. From here on it
        // works only with this project's own copy (25 Dec 2026 recheck: the
        // first project's data points used to land in the second one).
        const session = state._projectSession;
        const stillOpen = () => state._projectSession === session;
        const heldKey = heldListKey();
        if (supervising) {
            await setDoc(ref, JSON.parse(JSON.stringify(state.projectData)), { merge: true });
        } else {
            // Only what changed is sent, down to the field inside a section, and
            // each of those replaces the saved value outright. Anything no longer
            // in the project is removed. (A plain merge kept whatever was missing
            // from the new copy, so clearing the department, an Undo or a
            // restored snapshot could leave old entries behind in the database.)
            mergeHeldUpdate();
            let changes = changedFieldsForSave(state.projectData);
            // A real edit moves the "last updated" date, which is what the
            // supervisor and QIP Lead views use for "last activity" and
            // "stalled". (It used to be set once, when the project was made.)
            if (!skipHistory && (changes.sets.length || changes.dels.length)) {
                if (!state.projectData.meta || typeof state.projectData.meta !== 'object') state.projectData.meta = {};
                state.projectData.meta.updated = new Date().toISOString();
                state._historyBase = JSON.stringify(state.projectData); // the date alone is not an Undo step
                changes = changedFieldsForSave(state.projectData);
            }
            const { sets, dels, keys, clean } = changes;
            dropRevertedLists(heldKey, keys);
            if (sets.length || dels.length) {
                const body = {};
                const put = (path, value) => {
                    if (path.length === 1) body[path[0]] = value;
                    else { if (!body[path[0]] || typeof body[path[0]] !== 'object') body[path[0]] = {}; body[path[0]][path[1]] = value; }
                };
                sets.forEach(([path, value]) => put(path, value));
                dels.forEach(path => put(path, deleteField()));
                // Lists (data points, PDSA cycles, stakeholders...) are saved
                // as one piece. Writing this screen's copy as it stands wiped
                // whatever another device had added to the same list meanwhile,
                // and an offline device did the same when it reconnected
                // (25 Dec 2026 review, C1). So: online, the list is merged with
                // the database's copy inside a transaction; offline, lists are
                // kept on this device (and in local storage) and merged the
                // same way on reconnecting. Text boxes save as before.
                const listKeys = sets.filter(([path, value]) => path.length === 1 && Array.isArray(value)).map(([path]) => path[0]);
                const baseThen = { ...(state._serverBase || {}) };
                let writeSets = sets, savedKeys = keys;
                if (listKeys.length && navigator.onLine === false) {
                    holdListsOffline(heldKey, listKeys, clean, baseThen);
                    listsHeld = true;
                    writeSets = sets.filter(([path]) => !listKeys.includes(path[0]));
                    savedKeys = keys.filter(k => !listKeys.includes(k));
                    Object.keys(body).forEach(k => { if (listKeys.includes(k)) delete body[k]; });
                }
                const fieldsFor = (extra) => [...writeSets.map(x => x[0]), ...dels, ...extra.map(k => [k])].map(path => new FieldPath(...path));
                const sendingLists = listKeys.length && navigator.onLine !== false;
                let merged = null;
                const sent = {}; // each list exactly as this save sent it
                if (sendingLists) listSavesRunning++;
                try {
                    if (sendingLists) {
                        try {
                            merged = await saveListsMerged(ref, body, listKeys, clean, fieldsFor, { stillOpen, heldKey, baseThen, sent });
                        } catch (e) {
                            // The device says it is online but the database cannot
                            // be reached: keep the lists here, as when offline.
                            if (!['unavailable', 'deadline-exceeded', 'failed-precondition'].includes(e && e.code)) throw e;
                            holdListsOffline(heldKey, listKeys, clean, baseThen);
                            listsHeld = true;
                            writeSets = sets.filter(([path]) => !listKeys.includes(path[0]));
                            savedKeys = keys.filter(k => !listKeys.includes(k));
                            Object.keys(body).forEach(k => { if (listKeys.includes(k)) delete body[k]; });
                            if (writeSets.length || dels.length) setDoc(ref, body, { mergeFields: fieldsFor([]) }).catch(() => {});
                        }
                    } else if (writeSets.length || dels.length) {
                        await setDoc(ref, body, { mergeFields: fieldsFor([]) });
                    }
                    if (state._serverBase && stillOpen()) {
                        savedKeys.forEach(k => { state._serverBase[k] = JSON.stringify(merged && k in merged ? merged[k] : clean[k]); });
                        if (merged && merged.pdsa) state._serverBase.pdsa = JSON.stringify(merged.pdsa);
                        dels.forEach(path => { if (path.length === 1) delete state._serverBase[path[0]]; });
                    }
                    if (sendingLists && !listsHeld) clearHeldLists(heldKey);
                    if (merged && Object.keys(merged).length && stillOpen() && applyMergedLists(merged, sent) && listSavesRunning === 1 && !_saveDebounceTimer) {
                        // Changed again while this save was running, with no
                        // other save waiting to carry it (an Undo, say).
                        setTimeout(() => { if (stillOpen()) window.saveData(true); }, 0);
                    }
                } finally {
                    if (sendingLists) {
                        listSavesRunning--;
                        // An update that came in while the list was being saved
                        // is looked at now that this device knows what it wrote.
                        if (!listSavesRunning && heldUpdate && applyHeldUpdate) { const d = heldUpdate; heldUpdate = null; setTimeout(() => applyHeldUpdate(d), 0); }
                    }
                }
            }
        }
        
        outcome = listsHeld ? 'held' : 'saved';
        const s = document.getElementById('save-status');
        if (listsHeld) {
            // Not in the database yet, so never "Saved". If the device thinks it
            // is online there is no "online" event to wait for: try again soon.
            if (stillOpen()) {
                setSaveStatus('offline');
                clearTimeout(_heldRetryTimer);
                if (navigator.onLine !== false) _heldRetryTimer = setTimeout(() => { if (stillOpen() && state._heldLists) window.saveData(true); }, 20000);
            }
        } else if(s) { 
            // Record save time and show persistent indicator. Something typed
            // since this save started is still waiting, so stay on "Saving…".
            window._lastSavedAt = Date.now();
            const stillWaiting = !!_saveDebounceTimer || !!(_typingEl && _typingEl.isConnected && _typingEl._typedCommitted !== _typingEl.value);
            setSaveStatus(stillWaiting ? 'saving' : 'saved');

            // Start / restart the "X min ago" updater
            if (!window._saveIntervalId) {
                window._saveIntervalId = setInterval(() => {
                    const el = document.getElementById('save-status');
                    if (!el || !window._lastSavedAt || window._saveStatusKind !== 'saved') return;
                    const mins = Math.floor((Date.now() - window._lastSavedAt) / 60000);
                    el.innerHTML = mins < 1
                        ? `<i data-lucide="check" class="w-4 h-4"></i><span class="hidden sm:inline">Saved just now</span>`
                        : `<i data-lucide="check" class="w-4 h-4"></i><span class="hidden sm:inline">Saved ${mins}m ago</span>`;
                    if(typeof lucide !== 'undefined') lucide.createIcons();
                }, 60000);
            }
        }
    } catch (e) {
        showToast(saveErrorMessage(e), "error");
    } finally {
        _savesInFlight = Math.max(0, _savesInFlight - 1);
    }
    return outcome;
};

// Dedicated save path for a supervisor's SLO 11 sign-off/comments (supervisor.js).
// Bypasses the isReadOnly guard in saveData() by design — it is the one legitimate
// write a reviewing supervisor makes, and it only ever persists the `assessment`
// field, never the trainee's checklist/PDSA/chart content, so browsing the rest of
// the project in "View Full Project" mode stays genuinely read-only.
// `keys` names the assessment fields this action changes; only those are
// written, so saving comments can never touch a sign-off and the reverse. The
// write runs in a transaction that first reads the server copy: if another
// supervisor (or this one in another tab) has changed the sign-off or the
// comments since this page was loaded, nothing is written, the page shows the
// newer copy, and the supervisor is told why (25 Dec 2026 review, B2).
const SIGNOFF_KEYS = ['signedOff', 'signedOffBy', 'signedOffByUid', 'signedOffByEmail', 'signedOffGmc', 'signedOffDate', 'signedOffByApproved', 'signedOffContent'];
const supervisorPart = (a) => {
    const out = {};
    SUPERVISOR_ASSESSMENT_FIELDS.forEach(k => { out[k] = (a && a[k] !== undefined) ? a[k] : null; });
    return out;
};
function rememberSupervisorBase(a) { state._supAssessmentBase = JSON.stringify(supervisorPart(a)); }
window.rememberSupervisorBase = rememberSupervisorBase;
window.saveSupervisorAssessment = async function(keys) {
    // Returns true when saved (or shown in the demo), false when it was not.
    if (state.isDemoMode) { showToast('Demo: shown here only, nothing is saved.', 'info'); return true; }
    if (!state.isSupervisorViewing || !state.supervisorTargetUid || !state.currentProjectId || !state.projectData) return false;
    if (!db) { showToast("Database not connected. Changes not saved.", "warning"); return false; }
    // Offline the database never answers, so the button used to do nothing
    // visible and the sign-off appeared later without warning. Refuse plainly.
    if (navigator.onLine === false) { showToast('You are offline, so this was not saved. Try again when you are connected.', 'error'); return false; }
    const fields = (Array.isArray(keys) && keys.length ? keys : SUPERVISOR_ASSESSMENT_FIELDS).filter(k => SUPERVISOR_ASSESSMENT_FIELDS.includes(k));
    // Only the supervisor-owned fields: traineeSeenAt belongs to the trainee,
    // and writing our (possibly older) copy of it would resurrect their badge.
    const a = state.projectData.assessment || {};
    const supervisorFields = {};
    fields.forEach(k => { supervisorFields[k] = a[k] !== undefined ? a[k] : ''; });
    const base = state._supAssessmentBase ? JSON.parse(state._supAssessmentBase) : null;
    const ref = doc(db, 'users/' + state.supervisorTargetUid + '/projects', state.currentProjectId);
    let conflict = null;
    try {
        await runTransaction(db, async (tx) => {
            const snap = await tx.get(ref);
            if (!snap.exists()) { conflict = { gone: true }; return; }
            const server = supervisorPart((snap.data() || {}).assessment);
            if (base) {
                // Which parts does this save depend on? A sign-off or revoke
                // depends on the sign-off state; comments depend on the comments.
                const watch = fields.some(k => SIGNOFF_KEYS.includes(k)) ? [...SIGNOFF_KEYS, 'supervisorComments'] : ['supervisorComments'];
                // A field the project never had (an imported or older one) counts
                // the same as a blank or "no": nobody has changed it.
                const moved = watch.filter(k => String(server[k] || '') !== String(base[k] || ''));
                if (moved.length) { conflict = { server, moved }; return; }
            }
            const update = {};
            Object.entries(supervisorFields).forEach(([k, v]) => { update['assessment.' + k] = v; });
            tx.update(ref, update);
        });
    } catch (e) {
        if (e && e.code === 'permission-denied') {
            // Tell the supervisor why: the project went, or their access did.
            let msg = 'Not saved: the trainee has removed you as a supervisor on this project, so you can no longer change it.';
            try {
                const still = await fetchProjectDoc(state.supervisorTargetUid, state.currentProjectId);
                if (still) msg = saveErrorMessage(e);
            } catch (err) { /* keep the message above */ }
            showToast(msg, 'error');
            return false;
        }
        showToast(saveErrorMessage(e), "error");
        return false;
    }
    if (conflict && conflict.gone) {
        showToast('Not saved: the trainee has deleted this project.', 'error');
        return false;
    }
    if (conflict) {
        // Show the newer copy. The caller restores the screen from it; comments
        // the supervisor typed are kept as a draft, not lost.
        const s = conflict.server;
        const who = s.signedOff ? `${s.signedOffBy || s.signedOffByEmail || 'another supervisor'} signed this project off${s.signedOffDate ? ' on ' + s.signedOffDate : ''}`
            : (conflict.moved.some(k => SIGNOFF_KEYS.includes(k)) ? 'the sign-off was changed by another supervisor' : 'another supervisor changed the comments');
        state._supConflictServer = s;
        showToast(`Not saved, because ${who} after you opened this page. The page now shows the latest version; anything you typed is still in the comments box.`, 'warning');
        return false;
    }
    try {
        Object.assign(a, supervisorFields);
        state.projectData.assessment = a;
        rememberSupervisorBase(a);
        // The read-only snapshot must include the sign-off too, or the next
        // refused edit elsewhere would roll the screen back to before it.
        if (state._readOnlySnapshot) {
            try {
                const snap = JSON.parse(state._readOnlySnapshot);
                snap.assessment = { ...(snap.assessment || {}), ...supervisorFields };
                state._readOnlySnapshot = JSON.stringify(snap);
            } catch (e) { state._readOnlySnapshot = JSON.stringify(state.projectData); }
        }
        // Keep the Supervisor Overview card in step without waiting for a refetch.
        const cached = (state.supervisorProjects || []).find(p => p.ownerUid === state.supervisorTargetUid && p.projectId === state.currentProjectId);
        if (cached) {
            cached._data = { ...(cached._data || {}), assessment: { ...((cached._data || {}).assessment || {}), ...supervisorFields } };
            Object.assign(cached, summariseProject(cached._data));
        }
        window._lastSavedAt = Date.now();
        setSaveStatus('saved');
        return true;
    } catch (e) {
        showToast(saveErrorMessage(e), "error");
        return false;
    }
};

// The trainee asks their supervisor to review the project, or takes the request
// back (note === null). Returns true once it is saved.
window.saveReviewRequest = async function(note) {
    const d = state.projectData;
    if (!d || state.isReadOnly || state.isSupervisorViewing) return false;
    if (!state.isDemoMode && navigator.onLine === false) {
        showToast('You are offline, so nothing was sent. Try again when you are connected.', 'error');
        return false;
    }
    const before = d.reviewRequest;
    const request = note === null
        ? { at: '', note: '' }
        : { at: isoAfter(d.assessment?.lastSupervisorActivityAt), note: String(note).trim().slice(0, 500) };
    d.reviewRequest = request;
    if (note !== null && d.meta) d.meta.updated = request.at;
    await window.saveData(true); // Undo leaves it alone (see ACCESS_FIELDS)
    if (state.isDemoMode) return true;
    // saveData has already said what went wrong if it was not saved.
    if (state._serverBase && state._serverBase.reviewRequest === JSON.stringify(request)) return true;
    if (state.projectData) {
        if (before === undefined) delete state.projectData.reviewRequest; else state.projectData.reviewRequest = before;
    }
    return false;
};

// Quick-add data point from dashboard widget
window.quickAddDataPoint = async function(confirmed) {
    if (!state.projectData || state.isReadOnly) return;
    const dateEl = document.getElementById('quick-add-date');
    const valEl = document.getElementById('quick-add-value');
    const phaseEl = document.getElementById('quick-add-phase');
    const date = normaliseDateInput(dateEl?.value);
    const value = readMeasureValue(valEl?.value);
    if (!date || isNaN(value)) {
        showToast('Please enter a date and a number', 'error');
        return;
    }
    const rangeMsg = impossibleValueMessage(value);
    if (rangeMsg) {
        valEl?.classList.add('border-red-400');
        valEl?.setAttribute('aria-invalid', 'true');
        showToast(rangeMsg, 'error');
        return;
    }
    valEl?.classList.remove('border-red-400');
    valEl?.removeAttribute('aria-invalid');
    const doubt = confirmed === true ? '' : unusualPointMessage(state.projectData.chartData, date, value);
    if (doubt) { window.showConfirmDialog(doubt, () => window.quickAddDataPoint(true), 'Add anyway', 'Check this point'); return; }
    const grade = phaseEl?.value || '';
    if (!Array.isArray(state.projectData.chartData)) state.projectData.chartData = [];
    state.projectData.chartData.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), date, value, grade, note: '' });
    state.projectData.chartData.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    // Not awaited: offline the database never answers, and the screen used to
    // sit unchanged, so people tapped again and added the point twice.
    if (window.saveData) window.saveData();
    showToast(`Added ${value} on ${formatUkDate(date)}`, 'success');
    // Reset value input, keep date
    if (valEl) valEl.value = '';
    // Refresh dashboard mini-chart if visible
    if (typeof R !== 'undefined' && R.renderAll) R.renderAll('dashboard');
};

// Undo history holds the states *before* each save. saveData() runs after the
// edit has already been applied, so the pre-edit state is kept separately in
// state._historyBase and pushed only when the project has actually changed.
// The SLO 11 sign-off fields belong to the supervisor. The trainee's own saves
// leave them out, so an offline edit, an Undo or an older copy of the project
// can never wipe (or fake) a sign-off. firestore.rules enforces the same.
const SUPERVISOR_ASSESSMENT_FIELDS = ['supervisorComments', 'signedOff', 'signedOffBy', 'signedOffByUid', 'signedOffByEmail', 'signedOffGmc', 'signedOffDate', 'lastSupervisorActivityAt', 'signedOffByApproved', 'signedOffContent'];
function withoutSupervisorFields(data) {
    if (!data) return data;
    // Which measure tab is open is this device's choice, never saved (C5).
    const { activeMeasureId, ...rest } = data;
    if (!rest.assessment || typeof rest.assessment !== 'object') return rest;
    const assessment = { ...rest.assessment };
    SUPERVISOR_ASSESSMENT_FIELDS.forEach(k => delete assessment[k]);
    return { ...rest, assessment };
}
// Copies the sign-off fields from `from` (what is on screen now) into `to`.
// Who can see a project (supervisors, QIP Leads, department, hide-from-lead,
// share link) is a setting, not part of the work: Undo, Redo and restoring a
// file keep it as it is now. Otherwise Undo could quietly switch a share link
// back on or move the project back into a department.
// The request for a supervisor's review is kept in the same way.
const ACCESS_FIELDS = ['supervisors', 'qipLeads', 'visibility', 'department', 'departmentName', 'sharing', 'reviewRequest'];
function keepAccessFields(from, to) {
    if (!to) return to;
    ACCESS_FIELDS.forEach(k => {
        if (from && from[k] !== undefined) to[k] = JSON.parse(JSON.stringify(from[k])); else delete to[k];
    });
    return to;
}

function keepSupervisorFields(from, to) {
    if (!to) return to;
    const src = (from && from.assessment) || {};
    if (!to.assessment || typeof to.assessment !== 'object') to.assessment = {};
    SUPERVISOR_ASSESSMENT_FIELDS.forEach(k => {
        if (src[k] !== undefined) to.assessment[k] = src[k]; else delete to.assessment[k];
    });
    return to;
}

// What the database holds for the open project, one JSON string per top-level
// field. The owner's save sends only the fields that differ from it, so two
// devices editing different parts of a project at once don't overwrite each
// other's work (a whole-document save used to wipe the other device's edit).
// ── Lists saved without wiping another device's additions (C1) ──────────────
const heldListKey = () => state.currentUser && state.currentProjectId ? `qip_offline_lists_${state.currentUser.uid}_${state.currentProjectId}` : null;
// Every project of this account with lists still waiting on this device.
function heldListKeysFor(uid) {
    let stored = [];
    try { stored = Object.keys(localStorage); } catch (e) { /* storage blocked */ }
    return [...new Set([...stored, ...unstoredLists.keys()])].filter(k => uid && k.startsWith(`qip_offline_lists_${uid}_`));
}
// Lists the device had no room to store, one JSON string per project: they last
// only as long as this page, so the person is told and asked before it closes.
const unstoredLists = new Map();
function storeHeldLists(key, stash) {
    const json = JSON.stringify(stash);
    try { localStorage.setItem(key, json); unstoredLists.delete(key); }
    catch (e) {
        if (!unstoredLists.has(key)) showToast('Your latest changes could not be sent and this device\'s storage is full, so they are only kept while this page stays open. Reconnect before you close it, or save a backup file from Export.', 'error');
        unstoredLists.set(key, json);
        if (key === heldListKey()) setSaveStatus('offline'); // says "keep this page open"
    }
}
function heldListsStash(key = heldListKey()) {
    if (!key) return null;
    if (unstoredLists.has(key)) return JSON.parse(unstoredLists.get(key));
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
}
function holdListsOffline(key, listKeys, clean, base) {
    if (!key) return;
    const stash = heldListsStash(key) || { sections: {}, base: {} };
    listKeys.forEach(k => {
        stash.sections[k] = clean[k];
        // The database's copy as this device last knew it: kept from the
        // first offline edit, so the merge on reconnecting knows what changed.
        if (!(k in stash.base)) stash.base[k] = base && base[k] !== undefined ? JSON.parse(base[k]) : null;
    });
    storeHeldLists(key, stash);
    if (key === heldListKey()) state._heldLists = true;
}
// Takes out lists that are back to what the database holds (an offline edit
// taken back by Undo), or they would return the next time the project opens.
// `changed` names the lists that still differ.
function dropRevertedLists(key, changed) {
    const stash = heldListsStash(key);
    if (!stash || !stash.sections) return;
    const reverted = Object.keys(stash.sections).filter(k => !changed.includes(k));
    if (!reverted.length) return;
    reverted.forEach(k => { delete stash.sections[k]; if (stash.base) delete stash.base[k]; });
    if (Object.keys(stash.sections).length) storeHeldLists(key, stash); else clearHeldLists(key);
}
function clearHeldLists(key) {
    if (key) unstoredLists.delete(key);
    if (key) { try { localStorage.removeItem(key); } catch (e) { /* ignore */ } }
    if (key === heldListKey()) state._heldLists = false;
}
// Runs the list part of a save as a transaction: reads the database's copy,
// and where another device has changed a list since this one last saw it,
// combines the two (merge.js) before writing. Returns the combined lists.
// One list save at a time: two at once (say, the reconnect save and a save
// for an edit) each read the database and the second wrote back its own,
// older copy over the first one's merge.
let listSaveQueue = Promise.resolve();
let listSavesRunning = 0;
// True when an update holds nothing this device did not already know it had
// written: the echo of its own list save. A transaction's write does not come
// back marked as this device's own, so without this it would replace the
// project on screen and lose anything changed since.
function isOwnListEcho(doc) {
    if (!state._serverBase || !state.projectData) return false;
    const data = doc.data() || {};
    const clean = withoutSupervisorFields(data) || {};
    const keys = new Set([...Object.keys(clean), ...Object.keys(state._serverBase)]);
    for (const k of keys) if (JSON.stringify(clean[k]) !== state._serverBase[k] && stableJson(clean[k]) !== stableJson(state._serverBase[k] === undefined ? undefined : JSON.parse(state._serverBase[k]))) return false;
    const sup = a => SUPERVISOR_ASSESSMENT_FIELDS.map(f => (a && typeof a === 'object' ? a[f] : undefined));
    return stableJson(sup(data.assessment)) === stableJson(sup(state.projectData.assessment));
}
function saveListsMerged(ref, body, listKeys, clean, fieldsFor, at) {
    const run = listSaveQueue.then(() => saveListsMergedNow(ref, body, listKeys, clean, fieldsFor, at));
    listSaveQueue = run.catch(() => {});
    return run;
}
// `at`: what was true when the save was asked for. If the project has been left
// since, the screen holds something else, so the copy taken then is used.
async function saveListsMergedNow(ref, body, listKeys, clean, fieldsFor, at) {
    let mergedOut = {};
    const open = at.stillOpen();
    // What is on screen now, which may already include an earlier merge.
    const now = open ? withoutSupervisorFields(state.projectData) || {} : clean;
    const known = open ? state._serverBase : at.baseThen;
    // The database's copy as this device last knew it, taken now: an update
    // arriving while the transaction runs must not move it, or a retry would
    // take the other device's addition as already known and write over it.
    const stash = heldListsStash(at.heldKey);
    const bases = {};
    listKeys.forEach(k => {
        const baseJson = stash && stash.base && k in stash.base ? JSON.stringify(stash.base[k]) : (known ? known[k] : undefined);
        bases[k] = baseJson === undefined ? undefined : JSON.parse(baseJson);
    });
    await runTransaction(db, async (tx) => {
        mergedOut = {};
        const snap = await tx.get(ref);
        const server = snap.exists() ? (snap.data() || {}) : {};
        const out = { ...body };
        const extra = [];
        listKeys.forEach(k => {
            const base = bases[k];
            const mine = JSON.parse(JSON.stringify(now[k] !== undefined ? now[k] : clean[k]));
            at.sent[k] = JSON.parse(JSON.stringify(mine));
            const value = (server[k] === undefined || stableJson(server[k]) === stableJson(base)) ? mine : mergeChanges(base, mine, server[k]).value;
            out[k] = value;
            mergedOut[k] = value;
        });
        // The flat PDSA list is only a copy of the cycles inside the change ideas.
        if (mergedOut.changeIdeas) {
            out.pdsa = mergedOut.changeIdeas.flatMap(i => (i && i.pdsaCycles) || []);
            mergedOut.pdsa = out.pdsa;
            if (!listKeys.includes('pdsa')) extra.push('pdsa');
        }
        tx.set(ref, out, { mergeFields: fieldsFor(extra) });
    });
    return mergedOut;
}
// Puts the saved lists on screen. `sent` is what the save sent: anything changed
// here since then is kept on top (it used to be replaced by the older, saved
// list, so a point added during a slow save vanished). Returns true if there
// was such a change.
function applyMergedLists(merged, sent) {
    const d = state.projectData;
    if (!d) return false;
    const later = Object.keys(sent).filter(k => stableJson(d[k]) !== stableJson(sent[k]));
    const next = {};
    Object.entries(merged).forEach(([k, v]) => { next[k] = later.includes(k) ? mergeChanges(sent[k], d[k], v).value : v; });
    // The flat PDSA list is only a copy of the cycles inside the change ideas.
    if (next.changeIdeas) next.pdsa = next.changeIdeas.flatMap(i => (i && i.pdsaCycles) || []);
    // Only lists that differ from the screen (another device added to them).
    const changed = Object.entries(next).filter(([k, v]) => stableJson(d[k]) !== stableJson(v));
    if (!changed.length) return later.length > 0;
    changed.forEach(([k, v]) => { d[k] = JSON.parse(JSON.stringify(v)); });
    migrateProjectData(d); // chartData points at the active measure again
    state._historyBase = JSON.stringify(d);
    showToast('Changes made on another device have been added to this project.', 'info');
    if (!isTypingInProject()) setTimeout(rerenderCurrentView, 0); else rerenderWhenIdle = true;
    return later.length > 0;
}
// Back online with lists kept on this device: send them (merged).
window.addEventListener('online', () => {
    if (state._heldLists && state.projectData && !state.isReadOnly && !state.isDemoMode) setTimeout(() => window.saveData && window.saveData(true), 1500);
});
// Opening a project that has lists kept on this device from an earlier
// offline visit (the page was closed or reloaded before reconnecting).
function restoreHeldLists(serverData) {
    const stash = heldListsStash();
    if (!stash || !stash.sections || !state.projectData) return false;
    Object.keys(stash.sections).forEach(k => {
        const { value } = mergeChanges(stash.base ? stash.base[k] : undefined, stash.sections[k], serverData ? serverData[k] : undefined);
        state.projectData[k] = value;
    });
    if (stash.sections.changeIdeas) state.projectData.pdsa = (state.projectData.changeIdeas || []).flatMap(i => (i && i.pdsaCycles) || []);
    migrateProjectData(state.projectData);
    state._heldLists = true;
    if (navigator.onLine !== false) setTimeout(() => window.saveData && window.saveData(true), 500);
    return true;
}

function setServerBase(data) {
    const base = {};
    const clean = withoutSupervisorFields(data) || {};
    Object.keys(clean).forEach(k => { base[k] = JSON.stringify(clean[k]); });
    state._serverBase = base;
}
function changedFieldsForSave(data) {
    const clean = withoutSupervisorFields(data) || {};
    const base = state._serverBase;
    const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v);
    const sets = [];   // [path, value]: path is [section] or [section, field]
    const dels = [];   // paths to remove
    const keys = [];   // sections that changed
    Object.keys(clean).forEach(k => {
        if (!k) return;
        const json = JSON.stringify(clean[k]);
        if (json === undefined || (base && base[k] === json)) return;
        keys.push(k);
        const now = JSON.parse(json);
        let before;
        try { before = base && base[k] !== undefined ? JSON.parse(base[k]) : undefined; } catch (e) { before = undefined; }
        // A section that is a set of named fields (checklist, meta, charter...)
        // is saved field by field, so a phone and a laptop editing different
        // boxes on the same page keep both edits. `assessment` is always saved
        // this way and never has fields removed: the sign-off inside it belongs
        // to the supervisor and is never sent from here.
        if (isMap(now) && (k === 'assessment' || isMap(before))) {
            const prev = isMap(before) ? before : {};
            Object.keys(now).forEach(sub => { if (sub && JSON.stringify(now[sub]) !== JSON.stringify(prev[sub])) sets.push([[k, sub], now[sub]]); });
            if (k !== 'assessment') Object.keys(prev).forEach(sub => { if (sub && !(sub in now)) dels.push([k, sub]); });
        } else {
            sets.push([[k], now]);
        }
    });
    // Sections the database still holds but the project no longer has (for
    // example an entry taken back by Undo).
    if (base) Object.keys(base).forEach(k => { if (k && k !== 'assessment' && k !== 'activeMeasureId' && JSON.stringify(clean[k]) === undefined) dels.push([k]); });
    return { sets, dels, keys, clean };
}

// Firestore keeps each project in one document of at most 1 MiB.
const SNAPSHOT_BUDGET = 800 * 1024; // leave room for the project to keep growing
function projectBytes(data) {
    try { return new Blob([JSON.stringify(data)]).size; } catch (e) { return JSON.stringify(data).length; }
}
function saveErrorMessage(e) {
    const msg = (e && e.message) || String(e);
    if (/maximum entity size|exceeds the maximum|too large/i.test(msg)) {
        return 'Not saved: this project has reached the database size limit (1 MB). Delete old snapshots (History) or export a backup, then try again.';
    }
    if ((e && e.code === 'permission-denied') || /permission/i.test(msg)) {
        return 'Not saved: the database refused this change. Check that you are still signed in and still have access to this project.';
    }
    return 'Save failed: ' + msg;
}

function resetHistory(data) {
    state.historyStack = [];
    state.redoStack = [];
    state._historyBase = data ? JSON.stringify(data) : null;
    updateUndoRedoButtons();
}

function pushHistory() {
    if (state.isReadOnly || !state.projectData) return;
    const current = JSON.stringify(state.projectData);
    if (state._historyBase && state._historyBase !== current) {
        state.historyStack.push(state._historyBase);
        if (state.historyStack.length > state.MAX_HISTORY) state.historyStack.shift();
        state.redoStack = [];
    }
    state._historyBase = current;
    updateUndoRedoButtons();
}

window.undo = () => {
    if (state.isReadOnly || !state.projectData) return;
    // An edit still waiting on the debounced save becomes its own undo step.
    clearTimeout(_saveDebounceTimer); _saveDebounceTimer = null;
    pushHistory();
    if (state.historyStack.length === 0) return;
    state.redoStack.push(JSON.stringify(state.projectData));
    const prevState = state.historyStack.pop();
    // Undo never takes back a supervisor's sign-off that arrived meanwhile.
    state.projectData = keepAccessFields(state.projectData, keepSupervisorFields(state.projectData, JSON.parse(prevState)));
    migrateProjectData(state.projectData); // re-sync chartData/chartSettings <-> measures[] references, lost during JSON round-trip
    state._historyBase = JSON.stringify(state.projectData);
    let currentView = document.querySelector('.view-section:not(.hidden)');
    if (currentView) {
        let viewName = currentView.id.replace('view-', '');
        R.renderAll(viewName);
    }
    window.saveData(true); 
    updateUndoRedoButtons();
    showToast("Undo", "info");
};

window.redo = () => {
    if (state.redoStack.length === 0 || state.isReadOnly || !state.projectData) return;
    state.historyStack.push(JSON.stringify(state.projectData));
    const nextState = state.redoStack.pop();
    state.projectData = keepAccessFields(state.projectData, keepSupervisorFields(state.projectData, JSON.parse(nextState)));
    migrateProjectData(state.projectData); // re-sync chartData/chartSettings <-> measures[] references, lost during JSON round-trip
    state._historyBase = JSON.stringify(state.projectData);
    let currentView = document.querySelector('.view-section:not(.hidden)');
    if (currentView) {
        let viewName = currentView.id.replace('view-', '');
        R.renderAll(viewName);
    }
    window.saveData(true);
    updateUndoRedoButtons();
    showToast("Redo", "info");
};

function updateUndoRedoButtons() {
    const undoBtn = document.getElementById('btn-undo');
    const redoBtn = document.getElementById('btn-redo');
    if (undoBtn) undoBtn.disabled = state.historyStack.length === 0;
    if (redoBtn) redoBtn.disabled = state.redoStack.length === 0;
}

function getAuthErrorDetails(error) {
    const errorCode = error.code || '';
    const errorDetails = {
        message: 'An unexpected error occurred. Please try again.',
        type: 'error',
        field: null,
        suggestion: null
    };

    switch (errorCode) {
        case 'auth/invalid-email':
            errorDetails.message = 'Please enter a valid email address.';
            errorDetails.field = 'email';
            break;
        case 'auth/email-already-in-use':
            errorDetails.message = 'This email is already registered. Try signing in instead.';
            errorDetails.field = 'email';
            errorDetails.suggestion = 'signin';
            break;
        case 'auth/user-not-found':
            errorDetails.message = 'No account found with this email address.';
            errorDetails.field = 'email';
            errorDetails.suggestion = 'register';
            break;
        case 'auth/wrong-password':
            errorDetails.message = 'Incorrect password. Please try again.';
            errorDetails.field = 'password';
            errorDetails.suggestion = 'reset';
            break;
        case 'auth/weak-password':
            errorDetails.message = 'Password is too weak. Use at least 8 characters.';
            errorDetails.field = 'password';
            break;
        case 'auth/missing-password':
            errorDetails.message = 'Please enter your password.';
            errorDetails.field = 'password';
            break;
        case 'auth/invalid-credential':
        case 'auth/invalid-login-credentials':
            errorDetails.message = 'Invalid email or password. Please check your details.';
            errorDetails.field = null;
            break;
        case 'auth/user-disabled':
            errorDetails.message = 'This account has been disabled. Please contact support.';
            errorDetails.type = 'warning';
            break;
        case 'auth/too-many-requests':
            errorDetails.message = 'Too many failed attempts. Please wait before trying again.';
            errorDetails.type = 'warning';
            errorDetails.suggestion = 'wait';
            break;
        case 'auth/popup-blocked':
            errorDetails.message = 'Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again, or use your email and password.';
            errorDetails.type = 'warning';
            break;
        case 'auth/network-request-failed':
            errorDetails.message = 'Network error. Please check your internet connection.';
            errorDetails.type = 'warning';
            break;
        default:
            errorDetails.message = `Authentication error: ${error.message || 'Unknown error'}`;
    }

    return errorDetails;
}

function setFieldError(fieldId, hasError, message = '') {
    const field = document.getElementById(fieldId);
    if (!field) return;

    const wrapper = field.parentElement;
    let errorSpan = wrapper.querySelector('.field-error');

    if (hasError) {
        field.classList.add('border-red-500', 'bg-red-50');
        field.classList.remove('border-slate-300');
        
        if (message && !errorSpan) {
            errorSpan = document.createElement('span');
            errorSpan.className = 'field-error text-red-500 text-xs mt-1 block';
            wrapper.appendChild(errorSpan);
        }
        if (errorSpan) {
            errorSpan.textContent = message;
        }
    } else {
        field.classList.remove('border-red-500', 'bg-red-50');
        field.classList.add('border-slate-300');
        
        if (errorSpan) {
            errorSpan.remove();
        }
    }
}

function clearFieldErrors() {
    setFieldError('email', false);
    setFieldError('password', false);
}

function isValidEmail(email) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
}

function setButtonLoading(button, isLoading, loadingText = 'Loading...', originalText = null) {
    if (!button) return;
    
    if (isLoading) {
        button.disabled = true;
        button.dataset.originalText = button.innerHTML;
        button.innerHTML = `<i data-lucide="loader-2" class="w-4 h-4 animate-spin inline mr-2"></i> ${loadingText}`;
        if (typeof lucide !== 'undefined') lucide.createIcons({ nodes: [button] });
    } else {
        button.disabled = false;
        button.innerHTML = originalText || button.dataset.originalText || 'Submit';
        if (typeof lucide !== 'undefined') lucide.createIcons({ nodes: [button] });
    }
}

if (auth) {
    onAuthStateChanged(auth, async (user) => {
        const isShared = await checkShareLink(user);
        if (isShared) return;

        state.currentUser = user;
        if (user) {
            // An admin account opens the read-only Admin view unless it has
            // switched to working on its own projects (remembered per device).
            // (As in the database rules, the address must have been confirmed.)
            state.isAdminAccount = !!(user.email && user.emailVerified && ADMIN_EMAILS.includes(user.email.toLowerCase()));
            state.isMasterAdmin = state.isAdminAccount && safeStorage.get('qip_admin_mode') !== 'own';
            document.getElementById('sidebar-admin-switch')?.classList.toggle('hidden', !state.isAdminAccount || state.isMasterAdmin);

            document.getElementById('app-container').classList.remove('hidden');
            document.getElementById('app-sidebar').classList.add('lg:flex');
            document.getElementById('auth-screen').classList.add('hidden');

            // The Supervisor and QIP Lead buttons are always shown; the cached
            // role only decides whether they look active until Firestore confirms.
            state.supervisorHasRole = !!safeStorage.get('rcem_is_supervisor');
            state.isQIPLead = !!safeStorage.get('rcem_is_qip_lead');
            updateRoleButtons();
            // Hide register screen if somehow visible
            const rs = document.getElementById('register-screen');
            if (rs) rs.classList.add('hidden');

            const ud = document.getElementById('user-display');

            if (state.isMasterAdmin) {
                if (ud) ud.textContent = '\uD83D\uDC41 Master Admin';
                const adminBar = document.getElementById('admin-bar');
                if (adminBar) adminBar.classList.remove('hidden');
                // Push content down so admin bar doesn't overlap nav
                const appContainer = document.getElementById('app-container');
                // (the bar wraps onto more lines on a phone, so use its real height)
                if (appContainer) appContainer.style.marginTop = ((adminBar?.offsetHeight) || 32) + 'px';
                // Show Admin Dashboard button in sidebar, relabel Switch Project
                const adminHomeBtn = document.getElementById('sidebar-admin-home');
                if (adminHomeBtn) adminHomeBtn.classList.remove('hidden');
                const switchLbl = document.getElementById('switch-project-label');
                if (switchLbl) switchLbl.textContent = 'All Projects';
                loadMasterAdminDashboard();
            } else {
                if (ud) ud.textContent = user.email;
                // Auto-save email to qipUsers so admin dashboard can resolve names
                if (db) {
                    // Only send a name when the account has one: email sign-ups have
                    // none here, and a blank would overwrite the name given at registration.
                    const profile = { email: user.email || '', lastLogin: new Date().toISOString() };
                    if (user.displayName) profile.displayName = user.displayName;
                    profileSaved = setDoc(doc(db, 'qipUsers', user.uid), profile, { merge: true }).catch(e => console.warn('[Profile] auto-save:', e));
                    if (!user.displayName) adoptProfileName(user);
                }
                const place = /[?&]action=/.test(window.location.search) ? null : placeToResume(user);
                if (place) {
                    window._howtoAutoShown = true; // a refresh, not a new visit
                    window.openProject(place.pid, place.view);
                } else loadProjectList();
                checkQIPLeadStatus(user);
                checkSupervisorStatus();
                // The installed app's "New Project" shortcut (manifest.json) opens /?action=new
                if (takeStartupParam('action') === 'new') setTimeout(() => window.createNewProject(), 300);
            }
        } else {
            document.getElementById('auth-screen').classList.remove('hidden');
            clearLeftoverCopy();
            // The installed app's "Demo Mode" shortcut (manifest.json) opens /?demo=true
            if (takeStartupParam('demo') === 'true') {
                const demoBtn = document.getElementById('demo-auth-btn');
                if (demoBtn) demoBtn.click();
            }
            // Reset admin state on logout
            state._ownProjectCount = undefined;
            supStartDone = false;
            state.isMasterAdmin = false;
            state.isAdminAccount = false;
            document.getElementById('sidebar-admin-switch')?.classList.add('hidden');
            const adminBar = document.getElementById('admin-bar');
            if (adminBar) adminBar.classList.add('hidden');
            const appContainer = document.getElementById('app-container');
            if (appContainer) appContainer.style.marginTop = '';
        }
    });
}

// Email accounts made before the name was attached to the account itself: take
// it from the profile saved at registration, so invites and sign-offs show it.
async function adoptProfileName(user) {
    try {
        await profileSaved;
        const snap = await getDoc(doc(db, 'qipUsers', user.uid));
        const name = snap.exists() ? String(snap.data().displayName || '').trim() : '';
        if (name && !user.displayName) await updateProfile(user, { displayName: name });
    } catch (e) { console.warn('[Profile] name:', e); }
}

// Called after a sign-off: keeps the name the supervisor gave, if the account had none.
window.rememberAccountName = async function(name) {
    const user = state.currentUser;
    if (!user || state.isDemoMode || !db || user.displayName || !name) return;
    try {
        await updateProfile(user, { displayName: name });
        await setDoc(doc(db, 'qipUsers', user.uid), { displayName: name }, { merge: true });
    } catch (e) { console.warn('[Profile] name:', e); }
};

// Reads a one-off start-up parameter from the address (the home-screen shortcuts in
// manifest.json use them) and removes it, so a reload or sign-out does not act on it again.
function takeStartupParam(name) {
    try {
        const url = new URL(window.location.href);
        if (!url.searchParams.has(name)) return null;
        const value = url.searchParams.get(name);
        url.searchParams.delete(name);
        window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
        return value;
    } catch (e) { return null; }
}

// Replaces the empty project list with a plain explanation when a share
// link cannot be opened (switched off, deleted, or offline).
function showShareLinkProblem(heading, text) {
    const inner = document.getElementById('project-list-inner');
    if (!inner) return;
    inner.innerHTML = `<div class="max-w-xl mx-auto mt-10 bg-white border border-slate-200 rounded-2xl p-6 text-center shadow-sm" role="alert">
        <i data-lucide="link-2-off" class="w-10 h-10 mx-auto text-slate-400 mb-3"></i>
        <h1 class="text-xl font-bold text-slate-800">${escapeHtml(heading)}</h1>
        <p class="text-sm text-slate-600 mt-2">${escapeHtml(text)}</p>
        <a href="${escapeHtml(window.location.pathname)}" class="inline-block mt-4 bg-rcem-purple text-white text-sm font-bold px-4 py-2 rounded-lg">Go to QIP Assist</a>
    </div>`;
    if (typeof lucide !== 'undefined') lucide.createIcons({ nodes: [inner] });
}

async function checkShareLink(viewerUser) {
    const urlParams = new URLSearchParams(window.location.search);
    const sharePid = urlParams.get('share');
    const shareUid = urlParams.get('uid');

    if (sharePid && shareUid) {
        state.isReadOnly = true;
        const ind = document.getElementById('readonly-indicator');
        if(ind) ind.classList.remove('hidden');
        
        document.getElementById('app-container').classList.remove('hidden');
        document.getElementById('auth-screen').classList.add('hidden');
        document.getElementById('app-sidebar').classList.add('lg:flex');
        document.body.classList.add('readonly-mode');
        
        try {
            if (!db) throw new Error("Database not connected");
            const docRef = doc(db, `users/${shareUid}/projects`, sharePid);
            const docSnap = await getDoc(docRef);
            if (docSnap.exists()) {
                // Normalise like every other way of opening a project, so an older
                // or sparse project can't crash a tab for the person viewing it.
                state.projectData = normaliseProjectData(docSnap.data());
                state.currentProjectId = sharePid;
                resetHistory(null);
                const title = state.projectData.meta?.title || 'QIP';
                const header = document.getElementById('project-header-title');
                if (header) header.textContent = title + " (Shared)";
                const topBar = document.getElementById('top-bar');
                if (topBar) topBar.classList.remove('hidden');
                showReadOnlyBanner(title, 'share', state.projectData.sharing?.ownerName || state.projectData.meta?.owner);
                window.router('dashboard');
                // Log this the same way qip_lead/supervisor cross-account views are
                // logged, so a plain share link can't view a trainee's project
                // invisibly to the audit trail. Best-effort: never blocks the view,
                // and still logs even if the visitor isn't signed in at all (a raw
                // link needs no account), recording what identity IS available.
                logProjectAccessEvent(db, {
                    viewerUid: viewerUser?.uid || '(unauthenticated)',
                    viewerEmail: viewerUser?.email || '(unauthenticated)',
                    viaRole: 'share_link',
                    ownerUid: shareUid,
                    projectId: sharePid,
                    projectTitle: state.projectData?.meta?.title || '',
                    action: 'viewed'
                });
            } else {
                showToast("Shared project not found.", "error");
                showShareLinkProblem('This shared project could not be found', 'It may have been deleted, or the link was copied incompletely. Ask the person who sent it for a new link.');
            }
        } catch (e) {
            const off = e?.code === 'permission-denied';
            showToast(off ? "This share link is switched off." : "Could not load shared project.", "error");
            showShareLinkProblem(off ? 'This share link is switched off' : 'Could not load the shared project',
                off ? "The project's owner has not switched this link on, or has switched it off. If you are their supervisor or QIP Lead, sign in to see the projects shared with you, or ask them for access."
                    : 'Check your connection and reload the page.');
        }
        return true;
    }
    return false;
}

// ─── Shared helpers for the QIP Lead / Supervisor overviews ─────────────────
// An approved Departmental QIP Lead sees the QIPs in their own department
// (set by the administrator when approving them) that the owner has not
// hidden. The database rules enforce both, so the query has to ask for
// exactly that: department == theirs and hideFromDeptQIPLead == false.
// (Needs the collection-group index on projects: department +
// visibility.hideFromDeptQIPLead, see firestore.indexes.json.)
async function fetchAllProjectsEnriched(department) {
    if (!department) return [];
    const snap = await getDocs(query(collectionGroup(db, 'projects'),
        where('department', '==', department),
        where('visibility.hideFromDeptQIPLead', '==', false)));
    const rows = [];
    const ownerUids = new Set();
    snap.forEach(docSnap => {
        const pathParts = docSnap.ref.path.split('/');
        if (pathParts.length < 4 || pathParts[0] !== 'users' || pathParts[2] !== 'projects') return;
        const ownerUid = pathParts[1];
        const d = docSnap.data() || {};
        // Owner opt-out from the blanket view (explicit invites still apply).
        if (d.visibility && d.visibility.hideFromDeptQIPLead === true) return;
        ownerUids.add(ownerUid);
        rows.push({ ownerUid, projectId: docSnap.id, projectTitle: d.meta?.title || 'Untitled QIP', traineeName: null, _data: d, ...summariseProject(d) });
    });
    const nameByUid = await resolveOwnerNames(ownerUids);
    rows.forEach(r => { r.traineeName = nameByUid[r.ownerUid]; });
    return rows;
}

async function resolveOwnerNames(uids) {
    const nameByUid = {};
    await Promise.all([...uids].map(async uid => {
        try {
            const uSnap = await getDoc(doc(db, 'qipUsers', uid));
            const ud = uSnap.exists() ? uSnap.data() : null;
            nameByUid[uid] = ud?.displayName || ud?.email || `User (${uid.substring(0, 8)}…)`;
        } catch (e) {
            nameByUid[uid] = `User (${uid.substring(0, 8)}…)`;
        }
    }));
    return nameByUid;
}

// Fetches each invited project and attaches the card summary. Projects that
// can't be read are kept but flagged, so the list is honest about them.
// With `kind` and `email`, an invite whose project no longer lists that person
// (they were removed) is dropped.
async function enrichInvitedProjects(projects, kind, email) {
    // Older invites stored the trainee's email as their name; show their
    // profile name instead where we can read it, else keep the email.
    const emailNamed = new Set((projects || []).filter(p => !p.traineeName || p.traineeName.includes('@')).map(p => p.ownerUid).filter(Boolean));
    const names = {};
    await Promise.all([...emailNamed].map(async uid => {
        try {
            const uSnap = await getDoc(doc(db, 'qipUsers', uid));
            if (uSnap.exists() && uSnap.data().displayName) names[uid] = uSnap.data().displayName;
        } catch (e) { /* keep the stored email */ }
    }));
    return Promise.all((projects || []).map(async proj => {
        const traineeName = names[proj.ownerUid] || proj.traineeName;
        const d = await fetchProjectDoc(proj.ownerUid, proj.projectId);
        if (!d) return { ...proj, traineeName, _data: {}, _unavailable: true, ...summariseProject({}) };
        if (kind && email && !stillListed(d, kind, email)) return null;
        return { ...proj, traineeName, projectTitle: d.meta?.title || proj.projectTitle, _data: d, ...summariseProject(d) };
    })).then(rows => rows.filter(Boolean));
}

function markOwn(rows) {
    const uid = state.currentUser?.uid;
    rows.forEach(r => { r._isOwn = !!uid && r.ownerUid === uid; });
    return rows;
}

function setBusy(on) {
    const o = document.getElementById('loading-overlay');
    if (o) o.classList.toggle('hidden', !on);
}

function cloneProjectData(d) {
    try { return JSON.parse(JSON.stringify(d || {})); } catch (e) { return { ...(d || {}) }; }
}

async function readUserRoles(user, label) {
    try {
        // A read while the sign-in save is still pending can come back without
        // the roles. Offline that save never finishes, so don't wait for ever.
        await Promise.race([profileSaved, new Promise(r => setTimeout(r, 4000))]);
        const roleSnap = await getDoc(doc(db, 'qipUsers', user.uid));
        return roleSnap.exists() ? (roleSnap.data().roles || []) : [];
    } catch (roleErr) {
        console.warn(`[${label}] Could not read qipUsers role:`, roleErr);
        if (roleErr?.code === 'permission-denied') {
            showToast(`Could not check ${label} role — Firestore permission denied on qipUsers. This usually means the qipUsers security rule needs updating.`, 'error');
        }
        return [];
    }
}

// ─── QIP Lead ────────────────────────────────────────────────────────────────
// The administrator's approval of this account as a QIP Lead, with the
// department it covers ({ department, departmentName }), or null.
async function readLeadApproval(uid) {
    try {
        const s = await getDoc(doc(db, 'deptQIPLeads', uid));
        return s.exists() ? (s.data() || {}) : null;
    } catch (e) {
        return null;
    }
}

async function loadQIPLeadProjects(user) {
    const hasLeadRole = (await readUserRoles(user, 'QIP Lead')).includes('qip_lead');
    const email = (user.email || '').toLowerCase();
    let projects = [];
    // The department-wide view is granted in the database rules only to
    // accounts the administrator has approved (the QIP Lead role itself is
    // self-selected), so no approval (or "permission denied") here means
    // "not approved yet": the dashboard explains that instead of an error.
    let deptViewDenied = false;
    let department = '', departmentName = '';
    if (hasLeadRole) {
        const approval = await readLeadApproval(user.uid);
        if (!approval) deptViewDenied = true;
        else {
            department = approval.department || '';
            departmentName = approval.departmentName || '';
            try {
                projects = await fetchAllProjectsEnriched(department);
            } catch (allErr) {
                console.warn('[QIPLead] Could not fetch department projects:', allErr);
                if (allErr?.code === 'permission-denied') deptViewDenied = true;
                else if (allErr?.code === 'failed-precondition') showToast('The department view needs a database index that has not been created yet. Please tell the administrator.', 'error');
                else showToast('Could not load the department\'s QIP projects — check your connection and press Refresh.', 'error');
            }
        }
    }
    // Individually-invited projects always show, including ones the owner has
    // hidden from the blanket department view.
    const invited = await getQIPLeadProjects(db, email);
    const have = new Set(projects.map(p => p.ownerUid + '/' + p.projectId));
    const missing = invited.filter(p => !have.has(p.ownerUid + '/' + p.projectId));
    if (missing.length) projects = projects.concat(await enrichInvitedProjects(missing, LEAD_INVITES, email));
    return { hasLeadRole, deptViewDenied, department, departmentName, projects: markOwn(projects) };
}

async function checkQIPLeadStatus(user) {
    if (!user?.uid || !user?.email || !db || state.isDemoMode) return;
    try {
        const { hasLeadRole, deptViewDenied, department, departmentName, projects } = await loadQIPLeadProjects(user);
        state.qipLeadProjects = projects;
        state.qipLeadHasRole = hasLeadRole;
        state.qipLeadDeptDenied = deptViewDenied;
        state.qipLeadDepartment = department;
        state.qipLeadDepartmentName = departmentName;
        state.qipLeadRequest = hasLeadRole && deptViewDenied ? await getMyRoleRequest(db, user.uid, 'qip_lead') : null;
        state.isQIPLead = hasLeadRole || projects.length > 0;
        state._leadRefreshedAt = new Date().toISOString();

        const leadHomeBtn = document.getElementById('sidebar-lead-home');
        const navBtn = document.getElementById('nav-lead-dashboard');
        const badge = document.getElementById('qip-lead-badge');
        updateRoleButtons();
        if (!state.isQIPLead) {
            // Role removed since last visit: clear the cache. The sidebar button
            // stays, so the view (which explains how to get access) is reachable.
            safeStorage.remove('rcem_is_qip_lead');
            [navBtn, badge].forEach(el => el && el.classList.add('hidden'));
            const lbl = document.getElementById('sidebar-lead-home-label');
            if (lbl) lbl.textContent = 'QIP Lead Overview';
            rerenderOverviewIfShowing('lead');
            return;
        }
        safeStorage.set('rcem_is_qip_lead', '1');

        const n = projects.length;
        // An unconfirmed email can't read invites (firestore.rules), so "0 shared" may just mean "not confirmed yet"
        const unverified = !!(state.currentUser && !state.isDemoMode && !state.currentUser.emailVerified);
        const verifyNote = unverified ? ' (confirm your email address to see shared projects)' : '';
        const badgeText = document.getElementById('qip-lead-badge-text');
        if (badge) badge.classList.remove('hidden');
        if (badgeText) {
            badgeText.textContent = hasLeadRole && deptViewDenied
                ? `QIP Lead — department-wide view awaiting approval; ${n} project${n !== 1 ? 's' : ''} shared with you`
                : hasLeadRole && !department
                ? `QIP Lead — the administrator has not set your department yet; ${n} project${n !== 1 ? 's' : ''} shared with you`
                : hasLeadRole
                ? (n > 0 ? `You can see ${n} QIP project${n !== 1 ? 's' : ''} in ${departmentName || 'your department'} as Departmental QIP Lead` : `Departmental QIP Lead (${departmentName || 'your department'}) — no QIP projects yet`)
                : `You have been added as QIP Lead on ${n} project${n !== 1 ? 's' : ''}`;
            if (n === 0) badgeText.textContent += verifyNote;
        }
        if (navBtn) navBtn.classList.remove('hidden');
        if (leadHomeBtn) leadHomeBtn.classList.remove('hidden');
        const leadHomeLbl = document.getElementById('sidebar-lead-home-label');
        if (leadHomeLbl) leadHomeLbl.textContent = n > 0 ? `QIP Lead Overview (${n})` : 'QIP Lead Overview';
        rerenderOverviewIfShowing('lead');
    } catch (e) {
        console.warn('[QIPLead] checkQIPLeadStatus error:', e);
    }
}

function overviewContainer() { return document.getElementById('qip-lead-dashboard-container'); }

function isOverviewShowing(kind) {
    const c = overviewContainer();
    return !!(c && !c.classList.contains('hidden') && c.dataset.overview === kind && !state.projectData);
}

// ─── Supervisor / QIP Lead view switcher ─────────────────────────────────────
// Both views are always reachable from the sidebar and the projects page.
// The role only decides whether the button looks active; without it, the
// view explains what it is for and how to get access.
function updateRoleButtons() {
    const show = (id, active) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.classList.remove('hidden');
        el.classList.toggle('role-btn-inactive', !active);
    };
    show('sidebar-supervisor-home', !!state.supervisorHasRole);
    show('sidebar-lead-home', !!state.isQIPLead);
    const sw = document.getElementById('role-view-switcher');
    if (sw) sw.classList.remove('hidden');
}

function roleSwitcherHTML(active) {
    const pill = (kind, label, icon, onclick) => {
        const on = kind === active;
        return `<button type="button" onclick="${onclick}" class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${on ? 'bg-rcem-purple text-white shadow-sm' : 'text-slate-600 hover:bg-white hover:text-rcem-purple'}" ${on ? 'aria-current="page"' : ''}>
            <i data-lucide="${icon}" class="w-3.5 h-3.5"></i>${label}</button>`;
    };
    return `<div class="inline-flex flex-wrap items-center gap-1 bg-slate-100 border border-slate-200 rounded-xl p-1 mb-4" role="navigation" aria-label="Switch view">
        <span class="text-[11px] font-semibold text-slate-500 uppercase tracking-wider px-2">View</span>
        ${pill('own', 'My projects', 'folder-open', 'window.returnToProjects()')}
        ${pill('supervisor', 'Supervisor view', 'shield-check', 'window.showSupervisorOverview()')}
        ${pill('lead', 'QIP Lead view', 'layout-dashboard', 'window.showQIPLeadDashboard()')}
    </div>`;
}

// Shown at the top of a role view when the account doesn't have that role yet.
function roleNoticeHTML(kind) {
    if (state.isDemoMode) {
        return `<div class="bg-amber-50 border border-amber-200 rounded-2xl p-4 mb-4 text-sm text-amber-900 flex items-start gap-3" role="status">
            <i data-lucide="info" class="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5"></i>
            <p><strong>Demo:</strong> these are made-up trainee projects showing what a ${kind === 'lead' ? 'Departmental QIP Lead' : 'Clinical Supervisor'} sees. Open one to browse it read-only${kind === 'supervisor' ? ' or try the sign-off page' : ''}. Nothing here is saved.</p>
        </div>`;
    }
    const isLead = kind === 'lead';
    const hasAccess = isLead ? state.isQIPLead : (state.supervisorHasRole || (state.supervisorProjects || []).length > 0);
    if (hasAccess) return '';
    const roleKey = isLead ? 'qip_lead' : 'supervisor';
    const roleName = isLead ? 'Departmental QIP Lead' : 'Clinical Supervisor';
    const what = isLead
        ? 'The QIP Lead view is a dashboard of the QI projects in your department: progress, stalled projects and sign-off status, with a CSV export for governance meetings.'
        : 'The Supervisor view lists the trainees who have added you as their supervisor, so you can browse their QIP read-only, add comments and record your sign-off. The formal record is the EM QIAT on risr/advance.';
    const how = isLead
        ? 'Trainees can also add you as QIP Lead on their project (Settings → Project access); those projects appear here even without the role. Seeing the projects in your department needs the administrator to approve your account and set your department.'
        : 'Trainees add you by your email address in Settings → Project access on their project. Their projects then appear here automatically.';
    return `<div class="bg-white border border-slate-200 rounded-2xl p-5 mb-4 shadow-sm" role="status">
        <p class="text-sm text-slate-700 mb-3 pb-3 border-b border-slate-100"><strong>Working on your own QIP?</strong> You don't need this view. <button type="button" onclick="window.returnToProjects()" class="text-rcem-purple font-bold underline">Go to My projects</button></p>
        <div class="flex items-start gap-3">
            <div class="w-10 h-10 rounded-xl ${isLead ? 'bg-indigo-100 text-indigo-600' : 'bg-teal-100 text-teal-600'} flex items-center justify-center flex-shrink-0">
                <i data-lucide="${isLead ? 'layout-dashboard' : 'shield-check'}" class="w-5 h-5"></i>
            </div>
            <div class="min-w-0">
                <p class="font-bold text-slate-800">Your account doesn't have the ${roleName} role yet</p>
                <p class="text-sm text-slate-600 mt-1">${what}</p>
                <p class="text-sm text-slate-600 mt-1">${how}</p>
                ${state.isMasterAdmin ? '<p class="text-xs text-slate-500 mt-1">You are signed in as the master admin: the Admin Dashboard already shows every project.</p>' : ''}
                <div class="mt-3 flex flex-wrap items-center gap-2">
                    <button type="button" onclick="window.addAccountRole('${roleKey}')" class="bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-bold px-3 py-2 rounded-lg flex items-center gap-1.5">
                        <i data-lucide="user-plus" class="w-3.5 h-3.5"></i> ${isLead ? 'I lead QI in a department: add the' : 'I supervise trainees: add the'} ${roleName} role
                    </button>
                    <span class="text-[11px] text-slate-400">Adding a role is logged for audit purposes. You can remove it in Settings.</span>
                </div>
            </div>
        </div>
    </div>`;
}

// Adds a role from the role view itself (same write and audit log as Settings).
window.addAccountRole = async function(role) {
    if (!state.currentUser || !db || state.isDemoMode) return;
    try {
        const snap = await getDoc(doc(db, 'qipUsers', state.currentUser.uid));
        const roles = snap.exists() ? (snap.data().roles || []) : [];
        if (!roles.includes(role)) roles.push(role);
        await setDoc(doc(db, 'qipUsers', state.currentUser.uid), { email: state.currentUser.email || '', roles }, { merge: true });
        logRoleAuditEvent(db, {
            uid: state.currentUser.uid,
            email: state.currentUser.email || '',
            displayName: state.currentUser.displayName || '',
            role,
            action: 'added',
            source: 'role_view'
        });
        showToast('Role added', 'success');
        await window.refreshRoleOverview(role === 'qip_lead' ? 'lead' : 'supervisor', { silent: true });
        askForRoleDetails(state.currentUser, [role]);
    } catch (e) {
        showToast('Failed to add the role: ' + e.message, 'error');
    }
};

// Supervisor and QIP Lead are self-selected, so the administrator asked to be
// told who is asking: this opens the details form (role-requests.js), which
// also emails the administrator once that is set up.
function askForRoleDetails(user, roles) {
    const wanted = (roles || []).filter(r => REQUEST_ROLES.includes(r));
    if (!wanted.length || !user || !db || state.isDemoMode || state.isAdminAccount) return;
    openRoleRequestForm(db, user, wanted, sent => {
        if (sent && wanted.includes('qip_lead')) window.refreshRoleOverview('lead', { silent: true });
        startInSupervisorView();
    });
}

// "Send my details" / "Update my details" on the QIP Lead view.
window.openMyRoleRequest = function(role) {
    askForRoleDetails(state.currentUser, [role]);
};

function decorateRoleOverview(container, kind) {
    const host = container.querySelector('.max-w-6xl') || container.querySelector('.max-w-5xl') || container;
    host.insertAdjacentHTML('afterbegin', roleSwitcherHTML(kind) + roleNoticeHTML(kind));
    if (typeof lucide !== 'undefined') lucide.createIcons({ nodes: [host] });
}

function renderRoleOverview(kind) {
    const container = overviewContainer();
    if (!container) return;
    if (kind === 'lead') {
        renderQIPLeadDashboard(container, state.qipLeadProjects || [], {
            hasRole: !!state.qipLeadHasRole,
            deptDenied: !!state.qipLeadDeptDenied,
            department: state.qipLeadDepartment || '',
            departmentName: state.qipLeadDepartmentName || '',
            request: state.qipLeadRequest || null,
            uid: state.currentUser?.uid || '',
            refreshing: !!state._leadRefreshing,
            refreshedAt: state._leadRefreshedAt
        });
    } else {
        renderSupervisorOverview(container, state.supervisorProjects || [], {
            refreshing: !!state._supRefreshing,
            refreshedAt: state._supRefreshedAt
        });
    }
    decorateRoleOverview(container, kind);
}

function rerenderOverviewIfShowing(kind) {
    if (isOverviewShowing(kind)) renderRoleOverview(kind);
}

// Shows the QIP Lead or Supervisor overview from anywhere in the app: leaves
// any open project, routes to the projects area and refreshes in the background.
function openRoleOverview(kind) {
    const container = overviewContainer();
    if (!container) return;
    leaveProjectContext();
    window.router('projects');
    const inner = document.getElementById('project-list-inner');
    if (inner) inner.classList.add('hidden');
    container.classList.remove('hidden');
    container.dataset.overview = kind;
    renderRoleOverview(kind);
    document.getElementById('content-area')?.scrollTo(0, 0);
    window.refreshRoleOverview(kind, { silent: true });
}

window.refreshRoleOverview = async function(kind, opts = {}) {
    if (state.isDemoMode) { rerenderOverviewIfShowing(kind); return; }
    if (!state.currentUser || !db) return;
    const flag = kind === 'lead' ? '_leadRefreshing' : '_supRefreshing';
    if (state[flag]) return;
    state[flag] = true;
    rerenderOverviewIfShowing(kind);
    try {
        if (kind === 'lead') await checkQIPLeadStatus(state.currentUser);
        else await checkSupervisorStatus();
        if (!opts.silent) showToast('List refreshed', 'success');
    } finally {
        state[flag] = false;
        rerenderOverviewIfShowing(kind);
    }
};

window.showQIPLeadDashboard = function() { openRoleOverview('lead'); };

window.switchToOwnProjects = function() {
    const container = overviewContainer();
    const inner = document.getElementById('project-list-inner');
    if (container) { container.classList.add('hidden'); delete container.dataset.overview; }
    if (inner) inner.classList.remove('hidden');
};

// Opens a fresh copy of someone else's project read-only for a QIP Lead.
window.viewLeadProject = async function(idx) {
    const proj = (state.qipLeadProjects || [])[idx];
    if (!proj) return;
    if (proj._unavailable) { showToast('That project could not be loaded — it may have been deleted or your access removed.', 'error'); return; }
    setBusy(true);
    const fresh = state.isDemoMode ? null : await fetchProjectDoc(proj.ownerUid, proj.projectId);
    setBusy(false);
    if (fresh) Object.assign(proj, { _data: fresh, projectTitle: fresh.meta?.title || proj.projectTitle, ...summariseProject(fresh) });
    const data = normaliseProjectData(cloneProjectData(fresh || proj._data));

    leaveProjectContext();
    state.projectData = data;
    state.currentProjectId = proj.projectId;
    state.leadTargetUid = proj.ownerUid;
    state.isReadOnly = true;
    state.isLeadViewing = true;
    resetHistory(null);
    // Audit trail: a Departmental QIP Lead opening someone else's project.
    if (!proj._isOwn) {
        logProjectAccessEvent(db, {
            viewerUid: state.currentUser?.uid,
            viewerEmail: state.currentUser?.email,
            viaRole: 'qip_lead',
            ownerUid: proj.ownerUid,
            projectId: proj.projectId,
            projectTitle: data.meta?.title || proj.projectTitle || 'Untitled QIP',
            action: 'viewed'
        });
    }
    const title = data.meta?.title || proj.projectTitle || 'QIP';
    const topBar = document.getElementById('top-bar');
    if (topBar) topBar.classList.remove('hidden');
    const headerTitle = document.getElementById('project-header-title');
    if (headerTitle) headerTitle.textContent = title + ' — QIP Lead View';
    showReadOnlyBanner(title, 'lead');
    window.router('dashboard');
    document.getElementById('content-area')?.scrollTo(0, 0);
    if (state.isDemoMode) showToast('Demo project — viewing read-only', 'info');
    else showToast('Viewing read-only' + (fresh ? '' : ' (offline copy — may not be the latest)'), fresh ? 'info' : 'warning');
};

window.returnFromLeadView = function() { openRoleOverview('lead'); };

// ─── Add/Remove QIP Lead button handlers (called from supervisor view) ───────
// Owner-controlled opt-out from their department's QIP Lead view. The
// database rules enforce it (a lead's read is refused unless the flag is
// exactly false), so it is always written as a true/false value.
window.toggleHideFromDeptLead = function(hidden) {
    if (!state.projectData || !canManageAccess()) return;
    if (!state.projectData.visibility || typeof state.projectData.visibility !== 'object') state.projectData.visibility = {};
    state.projectData.visibility.hideFromDeptQIPLead = !!hidden;
    if (window.saveData) window.saveData();
    showToast(hidden ? "Project hidden from your department's QIP Lead" : "Your department's QIP Lead can see this project again", 'info');
};

// ─── Departments (kept by the administrator) ─────────────────────────────────
async function fetchDepartments() {
    if (!db || state.isDemoMode) return [];
    try {
        const snap = await getDocs(collection(db, 'departments'));
        const out = [];
        snap.forEach(d => out.push({ id: d.id, name: (d.data() || {}).name || d.id }));
        out.sort((a, b) => a.name.localeCompare(b.name, 'en-GB'));
        state.departments = out;
        return out;
    } catch (e) {
        console.warn('[Departments] could not load:', e);
        return state.departments || [];
    }
}

function departmentIdFor(name) {
    const slug = String(name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'department';
    return slug + '-' + Math.random().toString(36).slice(2, 6);
}

// Creates a department (admin only) and returns { id, name }.
async function createDepartment(name) {
    const clean = String(name || '').trim().slice(0, 200);
    if (!clean) return null;
    const existing = (await fetchDepartments()).find(d => d.name.toLowerCase() === clean.toLowerCase());
    if (existing) return existing;
    const id = departmentIdFor(clean);
    await setDoc(doc(db, 'departments', id), { name: clean, createdAtIso: new Date().toISOString() });
    state.departments = [...(state.departments || []), { id, name: clean }];
    return { id, name: clean };
}

// Owner picks the department this project belongs to (Project access panel).
window.setProjectDepartment = function(deptId) {
    const d = state.projectData;
    if (!d || !state.currentUser || !canManageAccess()) return;
    const dept = (state.departments || []).find(x => x.id === deptId);
    if (deptId && !dept) return;
    if (deptId) { d.department = dept.id; d.departmentName = dept.name; }
    else { delete d.department; delete d.departmentName; }
    if (!d.visibility || typeof d.visibility !== 'object') d.visibility = {};
    d.visibility.hideFromDeptQIPLead = d.visibility.hideFromDeptQIPLead === true;
    if (window.saveData) window.saveData();
    showToast(deptId
        ? (d.visibility.hideFromDeptQIPLead ? `Department set to ${dept.name}. The project is still hidden from its QIP Lead.` : `Department set to ${dept.name}. Its approved QIP Lead can now see this project.`)
        : 'Department cleared: no department QIP Lead can see this project.', 'success');
};

// Owner switches the share link on or off. It is off until the owner switches
// it on (sharing.linkOff === false). Off stops every copy of the link
// working at once (the database refuses the read); invitees keep access.
window.setShareLinkOn = function(on) {
    const d = state.projectData;
    if (!d || !state.currentUser || !canManageAccess()) return;
    d.sharing = { linkOff: !on };
    // Shown at the top of the shared copy, so a visitor knows whose project it is.
    if (on && state.currentUser.displayName) d.sharing.ownerName = state.currentUser.displayName;
    if (window.saveData) window.saveData();
    const box = document.getElementById('share-link-box');
    if (box) box.classList.toggle('hidden', !on);
    showToast(on ? 'Share link switched on: anyone with the link can view this project, including the names and email addresses in it.' : 'Share link switched off: the link no longer opens this project.', on ? 'info' : 'success');
};

// Fills the department list and the "who has opened this project" list in
// the Project access panel (qip-lead.js renderQIPLeadPanel).
window.loadProjectAccessExtras = async function() {
    const d = state.projectData;
    if (!d || !state.currentUser || state.isDemoMode) {
        const v = document.getElementById('project-access-views');
        if (v) v.textContent = state.isDemoMode ? 'Not recorded in the demo.' : '';
        return;
    }
    const ownerUid = state.currentUser.uid, projectId = state.currentProjectId;
    const sel = document.getElementById('project-dept-select');
    if (sel) {
        const depts = await fetchDepartments();
        const cur = state.projectData?.department || '';
        const list = depts.slice();
        if (cur && !list.some(x => x.id === cur)) list.push({ id: cur, name: (state.projectData.departmentName || cur) + ' (no longer listed)' });
        sel.innerHTML = `<option value="">Not set: no department QIP Lead can see it</option>` +
            list.map(x => `<option value="${escapeHtml(x.id)}" ${x.id === cur ? 'selected' : ''}>${escapeHtml(x.name)}</option>`).join('');
        if (!depts.length) sel.insertAdjacentHTML('afterend', '<p class="text-xs text-amber-700 mt-2">No departments have been added yet. The administrator adds them when approving a QIP Lead.</p>');
    }
    const views = document.getElementById('project-access-views');
    if (!views) return;
    try {
        const snap = await getDocs(query(collection(db, 'projectAccessLog'),
            where('ownerUid', '==', ownerUid), where('projectId', '==', projectId)));
        const rows = [];
        snap.forEach(x => rows.push(x.data() || {}));
        rows.sort((a, b) => String(b.createdAtIso || '').localeCompare(String(a.createdAtIso || '')));
        if (state.currentProjectId !== projectId) return;
        const roleName = r => ({ share_link: 'share link', supervisor: 'supervisor', qip_lead: 'QIP Lead' })[r] || r || '?';
        const actionName = x => ({ reviewed: 'opened to review', signed_off: 'signed off', signoff_revoked: 'withdrew the sign-off' })[x] || x;
        const who = r => r.viewerUid === '(unauthenticated)' ? 'Someone not signed in' : (r.viewerEmail || 'Signed-in user');
        views.innerHTML = rows.length === 0
            ? '<p class="italic text-slate-400">Nobody else has opened this project yet.</p>'
            : `<ul class="space-y-1 max-h-48 overflow-y-auto">${rows.slice(0, 50).map(r => `
                <li class="flex flex-wrap gap-x-2 border-b border-slate-100 pb-1">
                    <span class="text-slate-400 whitespace-nowrap">${r.createdAtIso ? escapeHtml(new Date(r.createdAtIso).toLocaleString('en-GB')) : '?'}</span>
                    <span class="text-slate-700 break-all">${escapeHtml(who(r))}</span>
                    <span class="text-slate-400">via ${escapeHtml(roleName(r.viaRole))}${r.action && r.action !== 'viewed' ? ' (' + escapeHtml(actionName(r.action)) + ')' : ''}</span>
                </li>`).join('')}</ul>${rows.length > 50 ? `<p class="mt-1 text-slate-400">Showing the latest 50 of ${rows.length}.</p>` : ''}`;
    } catch (e) {
        console.warn('[Access] could not load views:', e);
        views.textContent = e?.code === 'permission-denied'
            ? 'Could not load the list (the database rules may not have been updated yet).'
            : 'Could not load the list. Check your connection.';
    }
};

window.addQIPLeadBtn = async function() {
    const input = document.getElementById('qip-lead-email-input');
    if (!input) return;
    const email = input.value.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showToast('Please enter a valid email address', 'error'); return; }
    const d = state.projectData;
    if (!d || !state.currentUser || !canManageAccess()) return;
    if ((d.qipLeads || []).some(l => (l.email || l) === email)) { showToast('That email is already listed as a QIP Lead', 'info'); return; }
    if (email === String(state.currentUser?.email || '').toLowerCase()) { showToast('That is your own email address. Add your department\'s QIP Lead instead.', 'error'); return; }
    const success = await addQIPLeadToProject(
        db, state.currentUser.uid, state.currentProjectId,
        email,
        state.currentUser.displayName || state.currentUser.email,
        d.meta?.title || 'Untitled QIP'
    );
    if (success) {
        if (!d.qipLeads) d.qipLeads = [];
        d.qipLeads.push({ email, addedAt: new Date().toISOString() });
        if (window.saveData) window.saveData();
        input.value = '';
        // Re-render the lead panel
        const panel = document.getElementById('qip-lead-panel');
        if (panel) renderQIPLeadPanel(panel, db, state.currentUser.uid, state.currentProjectId);
    }
};

window.removeQIPLeadBtn = async function(idx) {
    const d = state.projectData;
    if (!d?.qipLeads || !canManageAccess()) return;
    const lead = d.qipLeads[idx];
    if (!lead || !canRemoveAccessNow()) return;
    // Same confirmation as removing a supervisor (25 Dec 2026 review, B10).
    window.showConfirmDialog(`Remove ${lead.email || lead} as QIP Lead? They will no longer be able to open this project.`, async () => {
        if (!(await removeQIPLeadFromProject(db, state.currentUser.uid, state.currentProjectId, lead.email || lead))) return;
        dropFromAccessList('qipLeads', lead);
        if (window.saveData) window.saveData();
        const panel = document.getElementById('qip-lead-panel');
        if (panel) renderQIPLeadPanel(panel, db, state.currentUser.uid, state.currentProjectId);
    }, 'Remove', 'Remove QIP Lead');
};

// One line on each project card saying what to do next, from the same
// coach as the dashboard banner, so the project list is not just titles.
function nextStepLine(d) {
    let ns = null;
    try { ns = nextStep(normaliseProjectData(JSON.parse(JSON.stringify(d || {})))); } catch (e) { return ''; }
    if (!ns || !ns.title) return '';
    return `<div class="project-next-step mt-3 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-sm text-slate-800">
        <span class="block text-xs font-bold text-slate-600">Your next step <span class="font-normal">· step ${Number(ns.stage) || 1} of 16</span></span>
        ${escapeHtml(ns.title)}
    </div>`;
}

async function loadProjectList() {
    if (state.isReadOnly) return;
    if (state.isMasterAdmin) { loadMasterAdminDashboard(); return; }
    window.router('projects');
    const topBar = document.getElementById('top-bar');
    if(topBar) topBar.classList.add('hidden');

    const listEl = document.getElementById('project-list');
    
    // The Quick Guide opens for first-time visitors, once per visit. With no
    // project yet it stays shut (see below): its cards would lead nowhere.
    if (state.isDemoMode) {
        maybeAutoShowHowTo();
        // Compute the stat chips from the actual demo dataset rather than
        // hardcoding numbers, so this card can never drift out of sync with
        // what the project itself contains (e.g. after editing pdsa cycles).
        const demo = getDemoData();
        const demoDataPoints = (demo.chartData || []).length;
        const demoPdsaCycles = Array.isArray(demo.changeIdeas)
            ? demo.changeIdeas.reduce((sum, idea) => sum + (idea.pdsaCycles || []).length, 0)
            : (demo.pdsa || []).length;
        const demoTeamMembers = (demo.teamMembers || []).length;
        listEl.innerHTML = `<div class="bg-white p-6 rounded-xl shadow-sm border-l-4 border-l-rcem-purple relative cursor-pointer group hover:shadow-md transition-all" onclick="window.openDemoProject()">
             <div class="absolute top-0 right-0 bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-1 uppercase tracking-wide rounded-bl">Worked example</div>
             <h2 class="font-bold text-lg text-slate-800 mb-1 group-hover:text-rcem-purple transition-colors"><button type="button" class="text-left">${escapeHtml(demo.meta.title)}</button></h2>
             <p class="text-xs text-slate-500 mb-4">${escapeHtml(demo.meta.owner)} · fictional example project</p>
             <div class="flex gap-2 text-xs font-medium text-slate-500 flex-wrap">
                <span class="bg-slate-100 px-2 py-1 rounded border border-slate-200 flex items-center gap-1"><i data-lucide="activity" class="w-3 h-3"></i> ${demoDataPoints} Data Points</span>
                <span class="bg-slate-100 px-2 py-1 rounded border border-slate-200 flex items-center gap-1"><i data-lucide="refresh-cw" class="w-3 h-3"></i> ${demoPdsaCycles} PDSA Cycles</span>
                <span class="bg-slate-100 px-2 py-1 rounded border border-slate-200 flex items-center gap-1"><i data-lucide="users" class="w-3 h-3"></i> ${demoTeamMembers} Team Members</span>
            </div>
            ${nextStepLine(demo)}
        </div>`;
        if(typeof lucide !== 'undefined') lucide.createIcons();
        return;
    }

    try {
        if (!db) throw new Error("No database connection");
        const snap = await getDocs(collection(db, `users/${state.currentUser.uid}/projects`));
        listEl.innerHTML = '';
        state._ownProjectCount = snap.size;
        showVerifyBoxOnProjects();
        if (!snap.empty) maybeAutoShowHowTo();
        if (snap.empty) {
            startInSupervisorView();
            listEl.innerHTML = `<div class="col-span-3 text-center p-10 bg-slate-50 rounded-xl border-2 border-dashed border-slate-300">
                <p class="text-sm text-slate-600 mb-3">You are signed in as <strong class="break-all">${escapeHtml(state.currentUser.email || '')}</strong></p>
                ${!state.currentUser.emailVerified && !state.supervisorHasRole ? '<p class="text-sm text-slate-600 mb-3">Been asked to supervise a project? <button type="button" onclick="window.showSupervisorOverview()" class="text-rcem-purple font-bold underline">Confirm your email address</button> to see it.</p>' : ''}
                <h2 class="text-lg font-bold text-slate-800 mb-1">Name your first project</h2>
                <p class="text-sm text-slate-600 mb-4">A rough title is fine and you can change it later. A six-step set-up then helps you choose a problem, an aim and your measures.</p>
                <button onclick="window.createNewProject()" class="bg-rcem-purple hover:bg-indigo-800 text-white font-bold px-5 py-3 rounded-lg inline-flex items-center justify-center gap-2"><i data-lucide="plus-circle" class="w-4 h-4"></i> Create your first QIP</button>
                <p class="text-sm mt-4"><button type="button" onclick="window.router('intro')" class="text-rcem-purple font-bold underline">Never done a QIP? Read the eight steps first</button></p>
            </div>`;
        }
        // Newest first; built in one go rather than re-parsing the list per card.
        const rows = [];
        snap.forEach(doc => rows.push({ id: doc.id, d: doc.data() || {} }));
        rows.sort((a, b) => String(b.d.meta?.created || '').localeCompare(String(a.d.meta?.created || '')));
        listEl.innerHTML = listEl.innerHTML + rows.map(({ id, d }) => {
            const created = formatUkDate(d.meta?.created || '');
            const titleText = escapeHtml(d.meta?.title || 'Untitled');
            return `
                <div class="bg-white p-6 rounded-xl shadow-sm border border-slate-200 cursor-pointer relative group hover:shadow-md transition-all" onclick="window.openProject(${jsArg(id)})">
                    <h2 class="font-bold text-lg text-slate-800 mb-1 pr-8 group-hover:text-rcem-purple transition-colors"><button type="button" class="block w-full text-left truncate" title="${titleText}">${titleText}</button></h2>
                    <p class="text-xs text-slate-500 mb-1">${created ? `Created: ${escapeHtml(created)}` : '&nbsp;'}</p>
                    ${nextStepLine(d)}
                    <button aria-label="Delete project: ${titleText}" title="Delete project" onclick="event.stopPropagation(); window.deleteProject(${jsArg(id)})" class="absolute top-4 right-4 text-slate-300 hover:text-red-500 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all p-2"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
                </div>`;
        }).join('');
        if(typeof lucide !== 'undefined') lucide.createIcons();
    } catch (e) {
        showToast("Failed to load projects: " + e.message, "error");
    }
}

window.createNewProject = async () => {
    if (state.isDemoMode) {
        showToast('Practice mode can\'t create projects. Sign in to start your own, or open the worked example to explore.', 'info');
        return;
    }
    const modal      = document.getElementById('new-project-modal');
    const titleInput = document.getElementById('new-project-title');
    const oldSubmit  = document.getElementById('new-project-submit');
    if (!modal || !titleInput) return;

    titleInput.value = '';
    titleInput.classList.remove('border-red-400', 'ring-1', 'ring-red-400');
    titleInput.removeAttribute('aria-invalid');
    document.getElementById('new-project-title-error')?.classList.add('hidden');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    if (typeof lucide !== 'undefined') lucide.createIcons();
    setTimeout(() => titleInput.focus(), 60);

    const submitBtn = oldSubmit.cloneNode(true);
    oldSubmit.parentNode.replaceChild(submitBtn, oldSubmit);
    if (typeof lucide !== 'undefined') lucide.createIcons();

    let creating = false; // a quick double Enter must not create two projects
    const doCreate = async () => {
        if (creating) return;
        const title = titleInput.value.trim();
        if (!title) {
            titleInput.classList.add('border-red-400', 'ring-1', 'ring-red-400');
            titleInput.setAttribute('aria-invalid', 'true');
            document.getElementById('new-project-title-error')?.classList.remove('hidden');
            titleInput.focus();
            return;
        }
        // A new project needs an answer from the database. Offline there is none,
        // so nothing appeared to happen and people made the project twice.
        if (navigator.onLine === false) {
            showToast('You are offline, so a new project cannot be created yet. Your title is still here: try again when you have a connection.', 'error');
            return;
        }
        creating = true;
        titleInput.onkeydown = null;
        modal.classList.add('hidden');
        modal.classList.remove('flex');

        let template = JSON.parse(JSON.stringify(emptyProject));
        template.meta.title = title;
        template.meta.created = new Date().toISOString();
        template.meta.updated = new Date().toISOString();

        try {
            if (!db) throw new Error('No DB connection');
            const docRef = await addDoc(collection(db, `users/${state.currentUser.uid}/projects`), template);
            showToast('Project created successfully', 'success');
            window.openProject(docRef.id);
            setTimeout(() => { if (window.startOnboarding) window.startOnboarding(); }, 600);
        } catch (e) {
            showToast('Failed to create project: ' + e.message, 'error');
        }
    };

    submitBtn.onclick = doCreate;
    titleInput.onkeydown = (e) => { if (e.key === 'Enter') doCreate(); };
};

// Deleting is permanent, so the dialog puts "Download backup" first and only
// enables Delete once a backup has been downloaded, or the person has ticked
// that they accept the project cannot be recovered.
window.deleteProject = async (id) => {
    if (!db || !state.currentUser) { showToast('Not connected — cannot delete right now.', 'error'); return; }
    document.getElementById('delete-project-modal')?.remove();

    let data = null;
    let loadError = '';
    try {
        const snap = await getDoc(doc(db, `users/${state.currentUser.uid}/projects`, id));
        if (snap.exists()) data = normaliseProjectData(snap.data());
        else loadError = 'This project could not be found.';
    } catch (e) {
        loadError = 'The project could not be loaded for a backup (' + e.message + ').';
    }
    const title = (data && data.meta && data.meta.title) || 'this project';
    const shared = data ? ((data.supervisors || []).length + (data.qipLeads || []).length) : 0;

    const modal = document.createElement('div');
    modal.id = 'delete-project-modal';
    modal.className = 'fixed inset-0 z-[80] bg-slate-900/60 flex items-center justify-center p-4';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'delete-project-title');
    modal.innerHTML = `
        <div class="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6">
            <div class="flex items-start gap-3 mb-4">
                <div class="w-10 h-10 rounded-full bg-red-100 text-red-600 flex items-center justify-center flex-shrink-0"><i data-lucide="alert-triangle" class="w-5 h-5"></i></div>
                <div>
                    <h3 id="delete-project-title" class="font-bold text-slate-900 text-lg leading-snug">Delete ${escapeHtml(title === 'this project' ? 'this project' : '\u201c' + title + '\u201d')}?</h3>
                    <p class="text-sm text-slate-600 mt-1">This permanently deletes the project and all its data${shared ? ', including access for the supervisor or QIP lead you shared it with' : ''}. It cannot be undone from the app.</p>
                </div>
            </div>
            <div class="rounded-xl border-2 border-amber-300 bg-amber-50 p-4 mb-4">
                <p class="text-sm font-bold text-amber-900 mb-1">Step 1: download a full backup</p>
                <p class="text-xs text-amber-800 mb-3">Keep the file somewhere safe. If you need the project back, use <strong>Import Backup</strong> on My Projects.</p>
                <button type="button" id="delete-project-backup" class="w-full flex items-center justify-center gap-2 bg-rcem-purple hover:bg-indigo-800 text-white font-bold px-4 py-2.5 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed" ${data ? '' : 'disabled'}>
                    <i data-lucide="download" class="w-4 h-4"></i> Download backup
                </button>
                <p id="delete-project-backup-status" class="text-xs mt-2 ${loadError ? 'text-red-700' : 'text-amber-800'}">${loadError ? escapeHtml(loadError) : 'Not downloaded yet.'}</p>
            </div>
            <label class="flex items-start gap-2 text-xs text-slate-600 mb-4 cursor-pointer">
                <input type="checkbox" id="delete-project-skip" class="mt-0.5">
                <span>Delete without a backup. I understand this project cannot be recovered.</span>
            </label>
            <div class="flex justify-end gap-2">
                <button type="button" id="delete-project-cancel" class="px-4 py-2 rounded-lg text-slate-700 hover:bg-slate-100 font-medium">Cancel</button>
                <button type="button" id="delete-project-confirm" class="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold disabled:opacity-40 disabled:cursor-not-allowed" disabled>Delete project</button>
            </div>
        </div>`;
    document.body.appendChild(modal);
    if (typeof lucide !== 'undefined') lucide.createIcons();

    const q = (sel) => modal.querySelector(sel);
    let backedUp = false;
    const refresh = () => { q('#delete-project-confirm').disabled = !(backedUp || q('#delete-project-skip').checked); };
    const close = () => { modal.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
    q('#delete-project-cancel').onclick = close;
    q('#delete-project-skip').onchange = refresh;
    q('#delete-project-backup').onclick = () => {
        try {
            const name = downloadProjectBackup(data);
            backedUp = true;
            const st = q('#delete-project-backup-status');
            st.className = 'text-xs mt-2 text-emerald-700 font-semibold';
            st.textContent = '\u2713 Backup downloaded: ' + name + '. Check it is in your Downloads before deleting.';
            refresh();
        } catch (e) {
            q('#delete-project-backup-status').textContent = 'Download failed: ' + e.message;
        }
    };
    q('#delete-project-confirm').onclick = async () => {
        const btn = q('#delete-project-confirm');
        btn.disabled = true;
        btn.textContent = 'Deleting\u2026';
        try {
            await deleteDoc(doc(db, `users/${state.currentUser.uid}/projects`, id));
            // The invites that showed this project to its supervisors and QIP
            // Leads hold its title and the trainee's name and email: remove
            // them too, so nothing about a deleted project is left behind.
            if (data) {
                const emailOf = x => (x && typeof x === 'object' ? x.email : x);
                await Promise.allSettled([
                    ...(data.supervisors || []).map(x => emailOf(x) && deleteInvite(db, SUPERVISOR_INVITES, emailOf(x), state.currentUser.uid, id)),
                    ...(data.qipLeads || []).map(x => emailOf(x) && deleteInvite(db, LEAD_INVITES, emailOf(x), state.currentUser.uid, id))
                ]);
            }
            close();
            loadProjectList();
            showToast(backedUp ? 'Project deleted. Your backup is in Downloads.' : 'Project deleted', 'info');
        } catch (e) {
            btn.textContent = 'Delete project';
            refresh();
            showToast('Failed to delete project: ' + e.message, 'error');
        }
    };
    q('#delete-project-backup').focus();
};

// Shows/hides the amber dot on the sidebar's "SLO 11 Sign-off" link whenever
// the supervisor has left activity the trainee hasn't opened that tab to see
// yet. Called on every project snapshot (live) and cleared by supervisor.js
// once the trainee actually opens the tab.
window.updateSupervisorNavBadge = function() {
    const badge = document.getElementById('nav-supervisor-badge');
    if (!badge) return;
    const a = state.projectData?.assessment;
    const unseen = !!(a && a.lastSupervisorActivityAt && a.lastSupervisorActivityAt > (a.traineeSeenAt || ''));
    badge.classList.toggle('hidden', !unseen || state.isSupervisorViewing);
};

window.openProject = (id, view = 'dashboard') => {
    leaveProjectContext();
    state.currentProjectId = id;

    if (!db) { showToast("No DB connection", "error"); return; }
    
    let firstLoad = true; // navigate to dashboard only once data is ready

    heldUpdate = null;
    const applySnapshot = applyHeldUpdate = (doc) => {
        if (doc.exists()) {
            // After the first load, ignore the echo of this user's own save (and
            // any snapshot identical to what is on screen). Re-rendering for it
            // would throw away the cursor and anything typed but not yet saved,
            // and would swap state.projectData for a copy mid-edit.
            if (!firstLoad) {
                // The echo of this user's own save. If an update from elsewhere
                // is being held, this newer copy already contains it together
                // with what was just saved, so it takes the held one's place
                // (no later snapshot arrives once the save is confirmed).
                const ownEcho = !!(doc.metadata && doc.metadata.hasPendingWrites);
                if (ownEcho && !heldUpdate) return;
                // A list save is running: wait until it has finished, then
                // look again (it may be this device's own write coming back).
                if (listSavesRunning) { heldUpdate = doc; return; }
                if (isOwnListEcho(doc)) { heldUpdate = null; return; }
                heldUpdate = null; // anything newer replaces an update that was being held
                const incoming = normaliseProjectData(doc.data());
                if (stableJson(incoming) === stableJson(state.projectData)) return;
                // A change from elsewhere (a second device, or the supervisor
                // saving comments) while this person is typing or has an edit
                // waiting to save: hold it. Applying it now would redraw the
                // page and lose their words. Their own save sends only the
                // boxes they changed, and the database then sends back the
                // combined project; if they change nothing, it is applied when
                // they leave the box.
                // Lists kept on this device while offline: combine them with
                // what arrived instead of letting it replace them, then send.
                if (state._heldLists && !_saveDebounceTimer && !isTypingInProject()) {
                    heldUpdate = doc;
                    mergeHeldUpdate();
                    setTimeout(() => window.saveData && window.saveData(true), 0);
                    return;
                }
                if (_saveDebounceTimer || isTypingInProject()) {
                    heldUpdate = doc;
                    if (!heldUpdateListening) {
                        heldUpdateListening = true;
                        document.addEventListener('focusout', () => setTimeout(() => {
                            if (heldUpdate && applyHeldUpdate && !_saveDebounceTimer && !isTypingInProject()) { const d = heldUpdate; heldUpdate = null; applyHeldUpdate(d); }
                        }, 0));
                    }
                    return;
                }
                state.projectData = incoming;
                setServerBase(incoming);
                state._historyBase = JSON.stringify(incoming);
            } else {
                state.projectData = normaliseProjectData(doc.data());
                setServerBase(doc.data());
                restoreHeldLists(doc.data());
                resetHistory(state.projectData);
            }
            
            const headerTitle = document.getElementById('project-header-title');
            if(headerTitle) headerTitle.textContent = state.projectData.meta.title;
            const renameBtn = document.getElementById('btn-rename-project');
            if(renameBtn) renameBtn.style.display = 'inline-flex';
            window.updateSupervisorNavBadge();

            if (firstLoad) {
                // First snapshot: data is ready — now it's safe to navigate
                firstLoad = false;
                // Make sure this project's supervisors and QIP leads have
                // per-project invites (moves older invites across). Background.
                syncProjectInvites(db, state.currentUser, id, state.projectData).catch(() => {});
                const topBar = document.getElementById('top-bar');
                if(topBar) topBar.classList.remove('hidden');
                if (window.applyProgressiveNavDisclosure) window.applyProgressiveNavDisclosure();
                window.router(document.getElementById('view-' + view) ? view : 'dashboard');
            } else {
                // Subsequent snapshots (live updates): re-render current view
                let currentView = document.querySelector('.view-section:not(.hidden)');
                if (currentView) {
                    let viewName = currentView.id.replace('view-', '');
                    if(viewName !== 'projects') window.router(viewName);
                }
            }
        } else if (!(doc.metadata && doc.metadata.fromCache)) {
            // The database itself says there is no such project: it was deleted
            // on another device. Say so and go back to the list. A save that
            // is waiting is dropped, or it would bring back part of the project.
            const wasOpen = !firstLoad;
            if (_saveDebounceTimer) { clearTimeout(_saveDebounceTimer); _saveDebounceTimer = null; }
            window.returnToProjects();
            showToast(wasOpen
                ? 'This project has been deleted on another device, so it has been closed.'
                : 'This project no longer exists. It may have been deleted on another device.', 'error');
        } else if (firstLoad && navigator.onLine === false) {
            // Offline, and this device holds no copy of the project.
            window.returnToProjects();
            showToast('This project is not stored on this device. Reconnect to open it.', 'error');
        }
    };
    window.unsubscribeProject = onSnapshot(doc(db, `users/${state.currentUser.uid}/projects`, id), applySnapshot, (error) => {
        showToast("Connection error: " + error.message, "error");
    });
};
// An update from another device is being held and this screen is about to save:
// combine the two first. PDSA cycles, data points and other lists are saved as
// one piece, so saving this screen's copy as it stood used to wipe whatever the
// other device had just changed in the same list, without a word.
let rerenderWhenIdle = false;
function mergeHeldUpdate() {
    if (!heldUpdate || !state.projectData || !state._serverBase) return;
    const theirs = normaliseProjectData(JSON.parse(JSON.stringify(heldUpdate.data())));
    heldUpdate = null;
    const base = {};
    Object.keys(state._serverBase).forEach(k => { base[k] = JSON.parse(state._serverBase[k]); });
    const mine = JSON.parse(JSON.stringify(withoutSupervisorFields(state.projectData)));
    const theirWork = withoutSupervisorFields(theirs);
    const { value, conflict, removed } = mergeChanges(base, mine, theirWork);
    const differs = stableJson({ ...value, meta: null }) !== stableJson({ ...mine, meta: null });
    keepSupervisorFields(theirs, value); // comments and sign-off are the supervisor's
    // The flat PDSA list is only a copy of the cycles inside the change ideas.
    if ((value.changeIdeas || []).length) value.pdsa = value.changeIdeas.flatMap(i => i.pdsaCycles || []);
    state.projectData = normaliseProjectData(value);
    setServerBase(theirs);
    state._historyBase = JSON.stringify(state.projectData);
    if (conflict) showToast('This project was changed on another device too. Where both changed the same box, the words on this screen were kept.', 'warning');
    else if (differs) showToast('Changes made on another device have been added to this project.', 'info');
    // Redraw once nobody is typing; at once if a row has gone, because the
    // boxes on screen find their row by its position.
    if (removed || !isTypingInProject()) setTimeout(rerenderCurrentView, 0); else rerenderWhenIdle = true;
}
function rerenderCurrentView() {
    rerenderWhenIdle = false;
    const v = document.querySelector('.view-section:not(.hidden)');
    if (!v || !state.projectData || v.id === 'view-projects') return;
    if (v.id === 'view-pdsa' && window.rerenderPDSAKeepingOpen) window.rerenderPDSAKeepingOpen();
    else window.router(v.id.replace('view-', ''));
}
document.addEventListener('focusout', () => setTimeout(() => {
    if (rerenderWhenIdle && !_saveDebounceTimer && !isTypingInProject()) rerenderCurrentView();
}, 0));
// True while the cursor is in a box on one of the project pages.
let heldUpdateListening = false;
let heldUpdate = null;        // the latest update from elsewhere that is waiting
let applyHeldUpdate = null;   // applies it to the project that is open now
function isTypingInProject() {
    const el = document.activeElement;
    return !!(el && el.closest && el.closest('.view-section') && (el.matches('textarea, select, [contenteditable="true"]') || (el.matches('input') && !['button', 'submit', 'checkbox', 'radio', 'range'].includes(el.type))));
}

// Sign-out: what this browser remembers about the account (its roles, which
// projects it had open). Settings that say nothing about anyone, such as which
// tips have been read, are kept.
function forgetAccountOnThisDevice() {
    ['rcem_is_supervisor', 'rcem_is_qip_lead', 'qip_admin_mode'].forEach(k => safeStorage.remove(k));
    try { Object.keys(localStorage).filter(k => k.startsWith('qip_active_measure_')).forEach(k => localStorage.removeItem(k)); } catch (e) { /* storage blocked */ }
    try { sessionStorage.removeItem(PLACE_KEY); } catch (e) { /* storage blocked */ }
}
// The offline copy could not be removed at sign-out: try again now that the
// page has reloaded and, if it still cannot be, say so until it is.
const COPY_LEFT_KEY = 'qip_offline_copy_left';
async function clearLeftoverCopy() {
    try { if (!db || !sessionStorage.getItem(COPY_LEFT_KEY)) return; } catch (e) { return; }
    try {
        await clearIndexedDbPersistence(db);
        sessionStorage.removeItem(COPY_LEFT_KEY);
    } catch (e) {
        console.warn('[Sign out] offline copy still not cleared:', e);
        if (document.getElementById('offline-copy-warning')) return;
        const box = document.createElement('div');
        box.id = 'offline-copy-warning';
        box.setAttribute('role', 'alert');
        box.className = 'bg-amber-50 border border-amber-300 text-amber-900 rounded-lg p-3 mb-4 text-sm';
        box.textContent = 'You are signed out, but a copy of the projects you opened is still on this computer. Close any other QIP Assist tabs, then reload this page to remove it.';
        document.getElementById('auth-form')?.before(box);
    }
}

function initAuthHandlers() {
    const authForm = document.getElementById('auth-form');
    
    if(authForm) {
        authForm.onsubmit = (e) => { e.preventDefault(); e.stopPropagation(); return false; };
        
        authForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            
            clearFieldErrors();
            
            const emailInput = document.getElementById('email');
            const passwordInput = document.getElementById('password');
            const submitBtn = authForm.querySelector('button[type="submit"]');
            
            const email = emailInput.value.trim();
            const password = passwordInput.value;
            
            if (!email || !isValidEmail(email)) {
                setFieldError('email', true, 'Please enter a valid email address');
                return;
            }
            
            if (!password || password.length < 6) {
                setFieldError('password', true, 'That password is too short. Please check it.');
                return;
            }
            
            if (!auth) {
                showToast("Authentication service unavailable.", "error");
                return;
            }
            
            setButtonLoading(submitBtn, true, 'Signing in...');
            
            try { 
                await signInWithEmailAndPassword(auth, email, password);
                showToast("Signed in successfully!", "success");
            } 
            catch (error) {
                const errorDetails = getAuthErrorDetails(error);
                if (errorDetails.field) {
                    setFieldError(errorDetails.field, true, errorDetails.message);
                }
                showToast(errorDetails.message, errorDetails.type);
                passwordInput.value = '';
                setButtonLoading(submitBtn, false, null, 'Sign In');
            }
        });
        
        const emailInput = document.getElementById('email');
        const passwordInput = document.getElementById('password');
        
        if (emailInput) {
            emailInput.addEventListener('input', () => setFieldError('email', false));
        }
        
        if (passwordInput) {
            passwordInput.addEventListener('input', () => setFieldError('password', false));
        }
    }

    const btnRegister = document.getElementById('btn-register');
    if (btnRegister) {
        btnRegister.addEventListener('click', () => window.showRegisterScreen());
    }

    const logoutBtn = document.getElementById('logout-btn');
    if(logoutBtn) {
        logoutBtn.addEventListener('click', async () => { 
            try {
                // Shared ED computers: nothing of this account may stay behind.
                // Changes not yet sent are given a few seconds to reach the
                // database; if they cannot (offline), ask before throwing them away.
                if (db && !state.isDemoMode) {
                    // Send what is still waiting on the typing pause, then wait
                    // for every save, list saves included (those are
                    // transactions, which waitForPendingWrites does not see).
                    flushPendingSave();
                    const giveUp = Date.now() + 4000;
                    const allSent = async () => {
                        while (_savesInFlight > 0 && Date.now() < giveUp) await new Promise(r => setTimeout(r, 50));
                        await waitForPendingWrites(db).catch(() => {});
                        return _savesInFlight === 0 && !heldListKeysFor(state.currentUser?.uid).length;
                    };
                    const sent = await Promise.race([allSent(), new Promise(r => setTimeout(() => r(false), 4500))]);
                    if (!sent) {
                        // Cancel leaves this waiting for ever, which simply means: not signed out.
                        await new Promise(r => window.showConfirmDialog(
                            'Some of your latest changes have not reached the database yet (you may be offline). If you sign out now they will be lost. Sign out anyway?',
                            () => r(true), 'Sign out anyway', 'Changes not saved yet'));
                    }
                }
                const uid = state.currentUser?.uid; // gone once signed out
                if(auth) await signOut(auth);
                // The offline copy of every project this browser opened, and the
                // AI key, are removed (25 Dec 2026 review, D6).
                try { safeStorage.remove('rcem_qip_ai_key'); state.aiKey = null; } catch (e) { /* ignore */ }
                heldListKeysFor(uid).forEach(k => clearHeldLists(k));
                forgetAccountOnThisDevice();
                if (db) {
                    try { await terminate(db); await clearIndexedDbPersistence(db); }
                    catch (e) {
                        // Tried again, with a warning, when the page reloads below.
                        console.warn('[Sign out] offline copy not cleared (another tab may be open):', e);
                        try { sessionStorage.setItem(COPY_LEFT_KEY, '1'); } catch (err) { /* storage blocked */ }
                    }
                }
                showToast("Signed out successfully", "info");
                state.currentUser = null;
                state.currentProjectId = null;
                state.projectData = null;
                setTimeout(() => window.location.reload(), 500);
            } catch (error) {
                showToast("Error signing out. Please try again.", "error");
            }
        });
    }

    const mobileMenuBtn = document.getElementById('mobile-menu-btn');
    if(mobileMenuBtn) {
        mobileMenuBtn.addEventListener('click', () => {
            const sidebar = document.getElementById('app-sidebar');
            if (sidebar.classList.contains('hidden')) window.openMobileMenu();
            else window.closeMobileMenu();
        });
    }

    const btnForgotPassword = document.getElementById('btn-forgot-password');
    if (btnForgotPassword) {
        btnForgotPassword.addEventListener('click', async () => {
            const emailInput = document.getElementById('email');
            const email = emailInput ? emailInput.value.trim() : '';
            if (!email || !isValidEmail(email)) {
                setFieldError('email', true, 'Enter your email address above first, then click Forgot Password.');
                return;
            }
            if (!auth) { showToast('Authentication service unavailable.', 'error'); return; }
            try {
                await sendPasswordResetEmail(auth, email);
                showToast(`Password reset email sent to ${email}. Check your inbox (and spam folder).`, 'success');
            } catch (error) {
                const details = getAuthErrorDetails(error);
                showToast(details.message, details.type);
            }
        });
    }

    const btnGoogleSignin = document.getElementById('btn-google-signin');
    if (btnGoogleSignin) {
        btnGoogleSignin.addEventListener('click', async () => {
            if (!auth) { showToast('Authentication service unavailable.', 'error'); return; }
            setButtonLoading(btnGoogleSignin, true, 'Signing in with Google...');
            try {
                const provider = new GoogleAuthProvider();
                provider.setCustomParameters({ prompt: 'select_account' });
                await signInWithPopup(auth, provider);
                showToast('Signed in with Google!', 'success');
            } catch (error) {
                // User closed the popup — don't show an error toast
                if (error.code === 'auth/popup-closed-by-user' || error.code === 'auth/cancelled-popup-request') {
                    setButtonLoading(btnGoogleSignin, false);
                    return;
                }
                const details = getAuthErrorDetails(error);
                showToast(details.message, details.type);
                setButtonLoading(btnGoogleSignin, false);
            }
        });
        // Firebase takes several seconds to notice a closed pop-up; coming back
        // to this window without having signed in is enough to offer it again.
        window.addEventListener('focus', () => setTimeout(() => {
            if (btnGoogleSignin.disabled && !state.currentUser) setButtonLoading(btnGoogleSignin, false);
        }, 2500));
    }

    const demoToggle = document.getElementById('demo-toggle');
    if(demoToggle) {
        demoToggle.addEventListener('change', (e) => {
            // Save anything typed and stop listening to the project first,
            // while still in the mode it was typed in (C7: an edit was lost and
            // the real project's updates kept arriving in the demo).
            leaveProjectContext();
            state.isDemoMode = e.target.checked;
            const wm = document.getElementById('demo-watermark');
            if (state.isDemoMode) { 
                if(wm) wm.classList.remove('hidden'); 
                loadDemoRoleViews();
                loadProjectList(); 
            } 
            else { 
                if(wm) wm.classList.add('hidden'); 
                // Swap the demo trainee projects back for the account's own.
                state.supervisorProjects = [];
                state.qipLeadProjects = [];
                state.supervisorHasRole = !!safeStorage.get('rcem_is_supervisor');
                state.isQIPLead = !!safeStorage.get('rcem_is_qip_lead');
                if (state.currentUser && state.currentUser.uid !== 'demo') { checkQIPLeadStatus(state.currentUser); checkSupervisorStatus(); }

                if (state.currentUser) loadProjectList(); 
                else {
                    const authScreen = document.getElementById('auth-screen');
                    if(authScreen) authScreen.classList.remove('hidden');
                }
            }
        });
    }

    const demoAuthBtn = document.getElementById('demo-auth-btn');
    if(demoAuthBtn) {
        demoAuthBtn.onclick = () => {
            state.isDemoMode = true;
            state.currentUser = { uid: 'demo', email: 'demo@example.org' };
            
            const appContainer = document.getElementById('app-container');
            if(appContainer) appContainer.classList.remove('hidden');
            
            const sb = document.getElementById('app-sidebar');
            if(sb) sb.classList.add('lg:flex');
            const as = document.getElementById('auth-screen');
            if(as) as.classList.add('hidden');
            const wm = document.getElementById('demo-watermark');
            if(wm) wm.classList.remove('hidden');
            if(demoToggle) demoToggle.checked = true;
            loadDemoRoleViews();
            loadProjectList();
            showToast("Practice mode: a worked example, nothing is saved", "success");
        };
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAuthHandlers);
} else {
    initAuthHandlers();
}

// Demo mode: sample trainee projects for the Supervisor and QIP Lead views,
// opened locally (nothing is fetched from or written to the database).
function loadDemoRoleViews() {
    const rows = getDemoCohort().map((p, i) => {
        const data = normaliseProjectData(p.data);
        return { ownerUid: 'demo-trainee-' + (i + 1), projectId: 'DEMO-' + (i + 1), traineeName: p.traineeName, traineeEmail: p.traineeEmail,
            projectTitle: data.meta?.title || 'QIP', addedAt: p.addedAt, _data: data, ...summariseProject(data) };
    });
    state.supervisorProjects = rows.map(r => ({ ...r }));
    state.qipLeadProjects = rows.map(r => ({ ...r, _isOwn: false }));
    state.supervisorHasRole = true;
    state.qipLeadHasRole = true;
    state.isQIPLead = true;
    state._supRefreshedAt = state._leadRefreshedAt = new Date().toISOString();
    updateRoleButtons();
}

window.openDemoProject = () => {
    state.projectData = normaliseProjectData(getDemoData());
    state.currentProjectId = 'DEMO';
    resetHistory(state.projectData);

    const header = document.getElementById('project-header-title');
    if(header) header.textContent = state.projectData.meta.title;
    
    const topBar = document.getElementById('top-bar');
    if(topBar) topBar.classList.remove('hidden');
    window.router('dashboard');
};

// The open project's share link, or '' when it isn't one of the person's own.
window.shareLinkUrl = () => (!state.currentProjectId || !state.currentUser || state.isReadOnly || state.isDemoMode) ? ''
    : `${window.location.origin}${window.location.pathname}?share=${encodeURIComponent(state.currentProjectId)}&uid=${encodeURIComponent(state.currentUser.uid)}`;

window.shareProject = () => {
    if(state.isDemoMode) { showToast("Cannot share demo projects.", "error"); return; }
    if (!state.currentProjectId || !state.currentUser || state.isReadOnly) { showToast("Open one of your own projects to share it.", "error"); return; }
    if (state.projectData?.sharing?.linkOff !== false) {
        showToast("The share link is switched off for this project. To let anyone with the link view it, switch it on under Share link at the bottom of the SLO 11 Sign-off page first.", "error");
        return;
    }
    const url = window.shareLinkUrl();
    const copied = () => showToast("Share link copied. Anyone with it can view this project. Each view is logged, and you can switch the link off here.", "success");
    // Clipboard access can be refused (older browsers, some NHS desktops): select the link so it can be copied by hand.
    const byHand = () => {
        const box = document.getElementById('share-link-url');
        if (box) { box.focus(); box.select(); }
        showToast('Your browser did not allow copying. The link is selected: press Ctrl+C, or press and hold it on a phone.', 'warning');
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(copied).catch(byHand);
    else byHand();
};

document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = (e.key || '').toLowerCase(); // Shift makes e.key 'Z' on most platforms
    if (key === 's') {
        e.preventDefault();
        if (!state.projectData || !state.currentProjectId) return;
        if (state.isReadOnly) { showToast("This project is read-only — nothing to save.", "info"); return; }
        // The box being filled in is part of the project too. Text boxes have
        // their own way to save mid-typing; others (dates, numbers) save when
        // they are left, so leave and come back.
        commitTypingNow();
        const box = document.activeElement;
        if (box && box.matches('input[onchange]') && !isTypedSaveField(box)) { box.blur(); if (box.isConnected) box.focus({ preventScroll: true }); }
        clearTimeout(_saveDebounceTimer); _saveDebounceTimer = null;
        const saving = window.saveData();
        if (state.isDemoMode) { showToast('Demo: nothing you change here is saved.', 'info'); return; }
        // Offline the database never answers, so say where things stand now.
        if (navigator.onLine === false) { if (!unstoredLists.size) showToast('You are offline. Your changes are kept on this device and sent when you reconnect.', 'info'); return; }
        saving.then(outcome => {
            if (outcome === 'saved') showToast("Project Saved", "success");
            else if (outcome === 'held') showToast('The database could not be reached. Your changes are kept on this device and will be sent when it can.', 'info');
        });
        return;
    }
    // Leave Ctrl+Z / Ctrl+Y to the browser while typing, so they undo text
    // rather than the whole project (which would also discard what was typed).
    const t = e.target;
    const typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if (typing || !state.projectData) return;
    if (key === 'z' && !e.shiftKey) { e.preventDefault(); window.undo(); }
    else if ((key === 'z' && e.shiftKey) || key === 'y') { e.preventDefault(); window.redo(); }
});

if(document.readyState === 'complete') {
    updateOnlineStatus();
} else {
    window.addEventListener('load', updateOnlineStatus);
}

if (typeof mermaid !== 'undefined') {
    mermaid.initialize({ 
        startOnLoad: false, 
        theme: 'base',
        themeVariables: {
            primaryColor: '#2d2e83',
            primaryTextColor: '#fff',
            primaryBorderColor: '#2d2e83',
            lineColor: '#94a3b8',
            secondaryColor: '#f1f5f9',
            tertiaryColor: '#eff6ff'
        }
    });
}

if (typeof lucide !== 'undefined') {
    lucide.createIcons();
}

window.checkFirebaseStatus = () => {
    return getFirebaseStatus();
};

// ─────────────────────────────────────────────────────────────────────────────
// REGISTRATION SCREEN — role selection + account creation
// ─────────────────────────────────────────────────────────────────────────────
let _regSelectedRoles = [];

window.showRegisterScreen = function() {
    const reg = document.getElementById('register-screen');
    const auth = document.getElementById('auth-screen');
    if (!reg) return;
    reg.classList.remove('hidden');
    if (auth) auth.classList.add('hidden');

    // Reset state
    _regSelectedRoles = [];

    // Reset step visibility
    const s1 = document.getElementById('reg-step-1');
    const s2 = document.getElementById('reg-step-2');
    if (s1) s1.classList.remove('hidden');
    if (s2) s2.classList.add('hidden');

    // Reset progress dots
    const d1 = document.getElementById('reg-dot-1');
    const d2 = document.getElementById('reg-dot-2');
    if (d1) { d1.classList.add('bg-rcem-purple'); d1.classList.remove('bg-slate-200'); }
    if (d2) { d2.classList.remove('bg-rcem-purple'); d2.classList.add('bg-slate-200'); }

    // Reset role cards
    ['trainee', 'supervisor', 'qip_lead'].forEach(role => {
        const card = document.getElementById(`role-card-${role}`);
        if (!card) return;
        card.classList.remove('border-rcem-purple', 'bg-indigo-50', 'shadow-md');
        const ind = card.querySelector('.role-check-indicator');
        if (ind) {
            ind.classList.remove('bg-rcem-purple', 'border-rcem-purple');
            ind.classList.add('border-slate-300');
            ind.innerHTML = '';
        }
    });

    // Clear errors
    const e1 = document.getElementById('reg-step1-error');
    const e2 = document.getElementById('reg-error');
    if (e1) { e1.classList.add('hidden'); e1.textContent = ''; }
    if (e2) { e2.classList.add('hidden'); e2.textContent = ''; }

    // Clear form fields
    ['reg-name', 'reg-email', 'reg-password'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });

    if (typeof lucide !== 'undefined') lucide.createIcons();
};

window.hideRegisterScreen = function() {
    const reg = document.getElementById('register-screen');
    const auth = document.getElementById('auth-screen');
    if (reg) reg.classList.add('hidden');
    if (auth) auth.classList.remove('hidden');
};

window.toggleRegRole = function(role) {
    const card = document.getElementById(`role-card-${role}`);
    if (!card) return;
    const ind = card.querySelector('.role-check-indicator');
    const errEl = document.getElementById('reg-step1-error');

    if (_regSelectedRoles.includes(role)) {
        // Guard: cannot deselect the only remaining role
        if (_regSelectedRoles.length === 1) {
            if (errEl) {
                errEl.textContent = 'You must keep at least one role selected.';
                errEl.classList.remove('hidden');
                setTimeout(() => errEl.classList.add('hidden'), 3000);
            }
            return;
        }
        _regSelectedRoles = _regSelectedRoles.filter(r => r !== role);
        card.setAttribute('aria-checked', 'false');
        card.classList.remove('border-rcem-purple', 'bg-indigo-50', 'shadow-md');
        if (ind) {
            ind.classList.remove('bg-rcem-purple', 'border-rcem-purple');
            ind.classList.add('border-slate-300');
            ind.innerHTML = '';
        }
    } else {
        _regSelectedRoles.push(role);
        card.setAttribute('aria-checked', 'true');
        card.classList.add('border-rcem-purple', 'bg-indigo-50', 'shadow-md');
        if (ind) {
            ind.classList.add('bg-rcem-purple', 'border-rcem-purple');
            ind.classList.remove('border-slate-300');
            ind.innerHTML = '<svg class="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="3"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>';
        }
        // Clear any error once a valid selection exists
        if (errEl) errEl.classList.add('hidden');
    }
};

window.regNextStep = function() {
    const errEl = document.getElementById('reg-step1-error');
    if (_regSelectedRoles.length === 0) {
        if (errEl) { errEl.textContent = 'Please select at least one role to continue.'; errEl.classList.remove('hidden'); }
        return;
    }
    if (errEl) errEl.classList.add('hidden');

    // Build role summary
    const roleLabels = { trainee: 'Trainee', supervisor: 'Clinical Supervisor', qip_lead: 'Departmental QIP Lead' };
    const summaryEl = document.getElementById('reg-roles-summary');
    if (summaryEl) {
        summaryEl.innerHTML = 'Roles selected: ' + _regSelectedRoles.map(r =>
            `<span class="font-bold text-rcem-purple">${roleLabels[r] || r}</span>`
        ).join(', ');
    }

    // Transition to step 2
    const s1 = document.getElementById('reg-step-1');
    const s2 = document.getElementById('reg-step-2');
    if (s1) s1.classList.add('hidden');
    if (s2) s2.classList.remove('hidden');

    // Update progress dots
    const d2 = document.getElementById('reg-dot-2');
    if (d2) { d2.classList.add('bg-rcem-purple'); d2.classList.remove('bg-slate-200'); }

    // Focus email
    setTimeout(() => { const em = document.getElementById('reg-email'); if (em) em.focus(); }, 80);
};

window.regGoBack = function() {
    const s1 = document.getElementById('reg-step-1');
    const s2 = document.getElementById('reg-step-2');
    if (s2) s2.classList.add('hidden');
    if (s1) s1.classList.remove('hidden');
    const d2 = document.getElementById('reg-dot-2');
    if (d2) { d2.classList.remove('bg-rcem-purple'); d2.classList.add('bg-slate-200'); }
};

function refreshRoleNavAfterRegistration(user) {
    if (!user || state.isMasterAdmin) return;
    checkQIPLeadStatus(user);
    checkSupervisorStatus();
}

// Returns true once the profile, with the chosen roles, is in the database.
async function saveUserProfileToFirestore(uid, email, displayName, roles) {
    if (!db) return false;
    const profile = {
        email: email || '',
        displayName: displayName || '',
        // arrayUnion: signing up again (e.g. with Google) adds roles, never removes existing ones.
        roles: arrayUnion(...roles)
    };
    try {
        // Signing up again keeps the date the profile was first made.
        const before = await getDoc(doc(db, 'qipUsers', uid));
        if (!before.exists() || !before.data().createdAt) profile.createdAt = new Date().toISOString();
        await setDoc(doc(db, 'qipUsers', uid), profile, { merge: true });
    } catch (e) {
        console.warn('[Register] Failed to save user profile to Firestore:', e);
        return false;
    }
    // Audit trail: log every role claimed at sign-up (esp. supervisor/qip_lead —
    // these are self-service, unverified claims today, so Jake asked for a log
    // he can audit). Best-effort — never blocks account creation.
    roles.forEach(role => {
        logRoleAuditEvent(db, { uid, email, displayName, role, action: 'added', source: 'registration' });
    });
    return true;
}

// The sign-in exists by now; the roles are saved separately, so a failure
// there is reported for what it is and can be tried again.
async function finishRegistration(user, email, displayName, roles, welcome) {
    const ok = await saveUserProfileToFirestore(user.uid, email, displayName, roles);
    const reg = document.getElementById('register-screen');
    if (reg) reg.classList.add('hidden');
    if (!ok) {
        window.showConfirmDialog(
            'Your account has been created, but the roles you chose could not be saved. Check your connection and try again, or add them later in Settings.',
            () => finishRegistration(user, email, displayName, roles, 'Your roles have been saved.'),
            'Try again', 'Roles not saved');
        return;
    }
    // Sign-in has already checked roles, possibly before they were saved — check again.
    refreshRoleNavAfterRegistration(user);
    askForRoleDetails(user, roles);
    showToast(welcome, 'success');
}

window.submitRegister = async function() {
    const nameEl = document.getElementById('reg-name');
    const emailEl = document.getElementById('reg-email');
    const passEl = document.getElementById('reg-password');
    const errEl = document.getElementById('reg-error');
    const submitBtn = document.getElementById('reg-submit-btn');

    const name = nameEl ? nameEl.value.trim() : '';
    const email = emailEl ? emailEl.value.trim() : '';
    const password = passEl ? passEl.value : '';

    // Safety net: roles must have been selected in step 1
    if (_regSelectedRoles.length === 0) {
        if (errEl) { errEl.textContent = 'Please go back and select at least one role.'; errEl.classList.remove('hidden'); }
        return;
    }

    if (!name && _regSelectedRoles.some(r => r !== 'trainee')) {
        if (errEl) { errEl.textContent = 'Please enter your name. Trainees see it on your comments and sign-off.'; errEl.classList.remove('hidden'); }
        nameEl?.focus();
        return;
    }
    if (!email || !isValidEmail(email)) {
        if (errEl) { errEl.textContent = 'Please enter a valid email address.'; errEl.classList.remove('hidden'); }
        return;
    }
    if (!password || password.length < 8) {
        if (errEl) { errEl.textContent = 'Password must be at least 8 characters.'; errEl.classList.remove('hidden'); }
        return;
    }
    if (errEl) errEl.classList.add('hidden');

    setButtonLoading(submitBtn, true, 'Creating account...');
    try {
        const roles = [..._regSelectedRoles];
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        // Supervisor and QIP Lead invites are matched by email, so the address
        // has to be proved before they open (firestore.rules checks email_verified).
        sendEmailVerification(cred.user).catch(e => console.warn('[Register] verification email:', e));
        if (name) await updateProfile(cred.user, { displayName: name.slice(0, 200) }).catch(e => console.warn('[Register] name:', e));
        // onAuthStateChanged will fire and load the app
        await finishRegistration(cred.user, email, name, roles, 'Account created successfully! Welcome.');
    } catch (error) {
        const details = getAuthErrorDetails(error);
        if (errEl) { errEl.textContent = details.message; errEl.classList.remove('hidden'); }
        setButtonLoading(submitBtn, false, null, 'Create Account');
    }
};

window.registerWithGoogle = async function() {
    const errEl = document.getElementById('reg-error');
    const googleBtn = document.getElementById('reg-btn-google');

    // Safety net: roles must have been selected in step 1
    if (_regSelectedRoles.length === 0) {
        if (errEl) { errEl.textContent = 'Please go back and select at least one role.'; errEl.classList.remove('hidden'); }
        return;
    }

    if (errEl) errEl.classList.add('hidden');
    setButtonLoading(googleBtn, true, 'Signing up with Google...');

    try {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const roles = [..._regSelectedRoles];
        const cred = await signInWithPopup(auth, provider);
        await finishRegistration(cred.user, cred.user.email, cred.user.displayName || '', roles, 'Account created with Google! Welcome.');
    } catch (error) {
        if (error.code === 'auth/popup-closed-by-user' || error.code === 'auth/cancelled-popup-request') {
            setButtonLoading(googleBtn, false, null, 'Sign up with Google');
            return;
        }
        const details = getAuthErrorDetails(error);
        if (errEl) { errEl.textContent = details.message; errEl.classList.remove('hidden'); }
        setButtonLoading(googleBtn, false, null, 'Sign up with Google');
    }
};

// ─────────────────────────────────────────────────────────────────────────────
// MASTER ADMIN DASHBOARD — read-only view of ALL users' projects
// ─────────────────────────────────────────────────────────────────────────────
async function loadMasterAdminDashboard() {
    if (!state.isMasterAdmin || !db) return;

    window.router('projects');
    const topBar = document.getElementById('top-bar');
    if (topBar) topBar.classList.add('hidden');

    // Patch the view-projects header for admin context
    const h1 = document.querySelector('#view-projects header h1');
    if (h1) h1.textContent = 'Master Admin — All Projects';
    const sub = document.querySelector('#view-projects header p');
    if (sub) sub.textContent = 'Read-only overview of every user\'s QIP projects';
    // Hide the "New Project" button for admin
    const newBtn = document.querySelector('#view-projects header button');
    if (newBtn) newBtn.classList.add('hidden');
    // Hide QIP lead badge
    const badge = document.getElementById('qip-lead-badge');
    if (badge) badge.classList.add('hidden');
    // Hide QIP lead dashboard container
    const leadCont = document.getElementById('qip-lead-dashboard-container');
    if (leadCont) leadCont.classList.add('hidden');

    const listEl = document.getElementById('project-list');
    if (!listEl) return;

    listEl.className = 'w-full'; // override grid
    listEl.innerHTML = `
        <div class="flex flex-col items-center justify-center py-16 text-center">
            <div class="animate-spin rounded-full h-10 w-10 border-4 border-rcem-purple border-t-transparent mb-4"></div>
            <p class="text-slate-500 font-medium">Loading all projects across all users&hellip;</p>
        </div>`;

    try {
        const snap = await getDocs(collectionGroup(db, 'projects'));
        state.adminAllProjects = [];
        const userMap = {};

        snap.forEach(docSnap => {
            const pathParts = docSnap.ref.path.split('/');
            // Path: users/{uid}/projects/{pid}
            if (pathParts.length < 4 || pathParts[0] !== 'users' || pathParts[2] !== 'projects') return;
            const ownerUid = pathParts[1];
            const projectId = docSnap.id;
            const data = docSnap.data();
            state.adminAllProjects.push({ ownerUid, projectId, data });
            if (!userMap[ownerUid]) userMap[ownerUid] = [];
            userMap[ownerUid].push({ projectId, data });
        });

        // Names come from each user's qipUsers profile, which is written at
        // every sign-in. (No personal emails are kept in this public file.)
        const userEmails = {};
        const fallbackName = (uid) => `User (${uid.substring(0, 8)}\u2026)`;
        await Promise.all(Object.keys(userMap).map(async (uid) => {
            try {
                const uSnap = await getDoc(doc(db, 'qipUsers', uid));
                const ud = uSnap.exists() ? uSnap.data() : {};
                userEmails[uid] = ud.email
                    ? (ud.displayName ? `${ud.displayName} (${ud.email})` : ud.email)
                    : (ud.displayName || fallbackName(uid));
            } catch (e) { userEmails[uid] = fallbackName(uid); }
        }));

        const totalProjects = state.adminAllProjects.length;
        const totalUsers = Object.keys(userMap).length;

        // Update admin bar count
        const countEl = document.getElementById('admin-project-count');
        if (countEl) countEl.textContent = `${totalProjects} project${totalProjects !== 1 ? 's' : ''} · ${totalUsers} user${totalUsers !== 1 ? 's' : ''}`;

        if (totalProjects === 0) {
            listEl.innerHTML = `
                <div id="admin-lead-requests"></div>
                <div class="text-center p-12 bg-slate-50 rounded-xl border-2 border-dashed border-slate-300">
                    <i data-lucide="inbox" class="w-10 h-10 mx-auto text-slate-300 mb-3"></i>
                    <h3 class="font-bold text-slate-600 mb-1">No Projects Found</h3>
                    <p class="text-slate-400 text-sm">No users have created QIP projects yet.</p>
                </div>`;
            if (typeof lucide !== 'undefined') lucide.createIcons();
            refreshLeadRequestCount();
            return;
        }

        // Render — grouped by user
        let html = `
            <div id="admin-lead-requests"></div>
            <div class="mb-6 grid grid-cols-3 gap-4">
                <div class="bg-rcem-purple text-white rounded-xl p-4 text-center">
                    <div class="text-2xl font-bold">${totalProjects}</div>
                    <div class="text-xs opacity-80 mt-1">Total Projects</div>
                </div>
                <div class="bg-indigo-600 text-white rounded-xl p-4 text-center">
                    <div class="text-2xl font-bold">${totalUsers}</div>
                    <div class="text-xs opacity-80 mt-1">Users</div>
                </div>
                <div class="bg-emerald-600 text-white rounded-xl p-4 text-center">
                    <div class="text-2xl font-bold">${state.adminAllProjects.reduce((s, p) => s + (p.data.pdsa || []).length, 0)}</div>
                    <div class="text-xs opacity-80 mt-1">Total PDSA Cycles</div>
                </div>
            </div>`;

        for (const [uid, projects] of Object.entries(userMap)) {
            const email = escapeHtml(userEmails[uid] || uid);
            html += `
                <div class="mb-8">
                    <div class="flex items-center gap-2 mb-3 pb-2 border-b border-slate-200">
                        <div class="w-7 h-7 bg-rcem-purple rounded-full flex items-center justify-center flex-shrink-0">
                            <i data-lucide="user" class="w-3.5 h-3.5 text-white"></i>
                        </div>
                        <span class="font-bold text-slate-700">${email}</span>
                        <span class="text-xs text-slate-400 ml-1">${projects.length} project${projects.length !== 1 ? 's' : ''}</span>
                    </div>
                    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">`;

            projects.forEach(({ projectId, data }, idx) => {
                const title = escapeHtml(data.meta?.title || 'Untitled');
                // Same figures as the QIP Lead and Supervisor overviews.
                const summary = summariseProject(data);
                const created = escapeHtml(formatUkDate(data.meta?.created || '') || '?');
                const updated = escapeHtml(summary._lastActivity ? (formatUkDate(String(summary._lastActivity).slice(0, 10)) || '?') : '?');
                const pdsaCount = summary._pdsaCount;
                const dataPoints = summary._dataPoints;
                const progress = summary._progress;

                html += `
                    <div class="bg-white p-5 rounded-xl shadow-sm border border-slate-200 hover:shadow-md transition-all cursor-pointer group"
                         onclick="window.adminViewProject(${jsArg(uid)}, ${jsArg(projectId)})">
                        <div class="flex items-start justify-between mb-2 gap-2">
                            <h3 class="font-bold text-slate-800 truncate group-hover:text-rcem-purple transition-colors" title="${title}">${title}</h3>
                            <span class="text-[10px] bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded font-semibold whitespace-nowrap flex-shrink-0">Read-only</span>
                        </div>
                        <p class="text-xs text-slate-400 mb-3">Created: ${created}&ensp;·&ensp;Last activity: ${updated}</p>
                        <div class="w-full bg-slate-100 rounded-full h-1.5 mb-3">
                            <div class="bg-rcem-purple h-1.5 rounded-full transition-all" style="width:${progress}%"></div>
                        </div>
                        <div class="flex flex-wrap gap-1.5 text-[11px] text-slate-500">
                            <span class="bg-slate-50 px-2 py-0.5 rounded border border-slate-200">
                                <i data-lucide="refresh-cw" class="w-3 h-3 inline mr-0.5"></i>${pdsaCount} PDSA
                            </span>
                            <span class="bg-slate-50 px-2 py-0.5 rounded border border-slate-200">
                                <i data-lucide="activity" class="w-3 h-3 inline mr-0.5"></i>${dataPoints} data pts
                            </span>
                            <span class="bg-slate-50 px-2 py-0.5 rounded border border-slate-200">
                                <i data-lucide="check-square" class="w-3 h-3 inline mr-0.5"></i>${progress}% complete
                            </span>
                        </div>
                    </div>`;
            });

            html += `</div></div>`;
        }

        listEl.innerHTML = html;
        if (typeof lucide !== 'undefined') lucide.createIcons();
        refreshLeadRequestCount();

    } catch (e) {
        console.error('[Admin] loadMasterAdminDashboard error:', e);
        listEl.innerHTML = `
            <div class="p-8 bg-red-50 rounded-xl border border-red-200 text-center">
                <i data-lucide="alert-circle" class="w-8 h-8 mx-auto text-red-500 mb-3"></i>
                <h3 class="font-bold text-red-700 mb-1">Failed to Load Projects</h3>
                <p class="text-red-600 text-sm mb-2">${escapeHtml(e.message)}</p>
                <p class="text-slate-500 text-xs">Make sure the Firestore collection group rules are set up correctly (see the rules provided).</p>
            </div>`;
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// ROLE & ACCESS AUDIT LOG — Master Admin only. Shows every self-service role
// claim (esp. Supervisor/QIP Lead, which are unverified today) and every time
// a QIP Lead or Supervisor opened someone else's project.
// ─────────────────────────────────────────────────────────────────────────────
window.showRoleAuditLog = async function() {
    if (!state.isMasterAdmin || !db) return;

    const listEl = document.getElementById('project-list');
    if (!listEl) return;
    document.getElementById('admin-bar-audit-btn')?.classList.add('hidden');
    document.getElementById('admin-bar-lead-requests-btn')?.classList.add('hidden');
    document.getElementById('admin-bar-projects-btn')?.classList.remove('hidden');

    const h1 = document.querySelector('#view-projects header h1');
    if (h1) h1.textContent = 'Master Admin — Role & Access Audit Log';
    const sub = document.querySelector('#view-projects header p');
    if (sub) sub.textContent = 'Every self-service role claim and every cross-account project view, most recent first.';

    listEl.className = 'w-full';
    listEl.innerHTML = `
        <div class="flex flex-col items-center justify-center py-16 text-center">
            <div class="animate-spin rounded-full h-10 w-10 border-4 border-rcem-purple border-t-transparent mb-4"></div>
            <p class="text-slate-500 font-medium">Loading audit log&hellip;</p>
        </div>`;

    // Best-effort ordered fetch; fall back to unordered + client-side sort if the
    // orderBy query fails (e.g. rules not yet updated, or index still building).
    async function fetchAuditCollection(name) {
        try {
            const { query, orderBy, limit } = await import('https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js');
            const snap = await getDocs(query(collection(db, name), orderBy('createdAtIso', 'desc'), limit(300)));
            return snap.docs.map(d => d.data());
        } catch (e) {
            console.warn(`[Audit] Ordered fetch of ${name} failed, falling back:`, e);
            try {
                const snap = await getDocs(collection(db, name));
                return snap.docs.map(d => d.data()).sort((a, b) => (b.createdAtIso || '').localeCompare(a.createdAtIso || ''));
            } catch (e2) {
                console.warn(`[Audit] Fallback fetch of ${name} also failed:`, e2);
                return null; // null = permission/connection error, distinct from an empty log
            }
        }
    }

    try {
        const [roleEvents, accessEvents] = await Promise.all([
            fetchAuditCollection('roleAuditLog'),
            fetchAuditCollection('projectAccessLog')
        ]);

        if (roleEvents === null && accessEvents === null) {
            listEl.innerHTML = `
                <div class="p-8 bg-red-50 rounded-xl border border-red-200 text-center">
                    <i data-lucide="alert-circle" class="w-8 h-8 mx-auto text-red-500 mb-3"></i>
                    <h3 class="font-bold text-red-700 mb-1">Could not load the audit log</h3>
                    <p class="text-slate-500 text-sm">This usually means the database rules in firestore.rules (in the repository) haven't been published in the Firebase console yet.</p>
                </div>`;
            if (typeof lucide !== 'undefined') lucide.createIcons();
            return;
        }

        const roleRows = roleEvents || [];
        const accessRows = accessEvents || [];
        const approvals = await fetchLeadApprovals();
        const supervisorClaims = roleRows.filter(r => r.role === 'supervisor' && r.action === 'added').length;
        const leadClaims = roleRows.filter(r => r.role === 'qip_lead' && r.action === 'added').length;

        let html = `
            <div class="mb-6 grid grid-cols-3 gap-4">
                <div class="bg-rcem-purple text-white rounded-xl p-4 text-center">
                    <div class="text-2xl font-bold">${roleRows.length}</div>
                    <div class="text-xs opacity-80 mt-1">Total Role Events</div>
                </div>
                <div class="bg-teal-600 text-white rounded-xl p-4 text-center">
                    <div class="text-2xl font-bold">${supervisorClaims}</div>
                    <div class="text-xs opacity-80 mt-1">Supervisor Claims</div>
                </div>
                <div class="bg-indigo-600 text-white rounded-xl p-4 text-center">
                    <div class="text-2xl font-bold">${leadClaims}</div>
                    <div class="text-xs opacity-80 mt-1">QIP Lead Claims</div>
                </div>
            </div>

            ${leadApprovalsHTML(approvals)}

            <h3 class="font-bold text-slate-800 mb-2">Role claims (registration + Settings)</h3>
            <div class="overflow-x-auto mb-8">
                <table class="w-full text-xs bg-white rounded-xl border border-slate-200 overflow-hidden">
                    <thead class="bg-slate-50 text-slate-500 uppercase text-[10px]">
                        <tr><th class="p-2 text-left">When</th><th class="p-2 text-left">Email</th><th class="p-2 text-left">Role</th><th class="p-2 text-left">Action</th><th class="p-2 text-left">Source</th></tr>
                    </thead>
                    <tbody>
                        ${roleRows.length === 0 ? '<tr><td colspan="5" class="p-4 text-center text-slate-400 italic">No role events logged yet.</td></tr>' : roleRows.map(r => `
                        <tr class="border-t border-slate-100 ${(r.role === 'supervisor' || r.role === 'qip_lead') && r.action === 'added' ? 'bg-amber-50' : ''}">
                            <td class="p-2 whitespace-nowrap">${r.createdAtIso ? new Date(r.createdAtIso).toLocaleString('en-GB') : '?'}</td>
                            <td class="p-2">${escapeHtml(r.email || r.uid || '?')}</td>
                            <td class="p-2 font-semibold">${escapeHtml(r.role || '?')}</td>
                            <td class="p-2">${({ added: '<span class="text-emerald-600 font-semibold">Added</span>', approved: '<span class="text-indigo-600 font-semibold">Approved by admin</span>', revoked: '<span class="text-red-500 font-semibold">Approval revoked</span>', rejected: '<span class="text-red-500 font-semibold">Rejected by admin</span>', account_deleted: '<span class="text-red-700 font-semibold">Deleted their account: finish clean-up (see runbook)</span>' })[r.action] || '<span class="text-red-500 font-semibold">Removed</span>'}</td>
                            <td class="p-2 text-slate-400">${escapeHtml(r.source || '?')}</td>
                        </tr>`).join('')}
                    </tbody>
                </table>
            </div>

            <h3 class="font-bold text-slate-800 mb-2">Cross-account project access (QIP Lead / Supervisor)</h3>
            <div class="overflow-x-auto">
                <table class="w-full text-xs bg-white rounded-xl border border-slate-200 overflow-hidden">
                    <thead class="bg-slate-50 text-slate-500 uppercase text-[10px]">
                        <tr><th class="p-2 text-left">When</th><th class="p-2 text-left">Viewer</th><th class="p-2 text-left">Via role</th><th class="p-2 text-left">Action</th><th class="p-2 text-left">Project</th></tr>
                    </thead>
                    <tbody>
                        ${accessRows.length === 0 ? '<tr><td colspan="5" class="p-4 text-center text-slate-400 italic">No cross-account project views logged yet.</td></tr>' : accessRows.map(r => `
                        <tr class="border-t border-slate-100">
                            <td class="p-2 whitespace-nowrap">${r.createdAtIso ? new Date(r.createdAtIso).toLocaleString('en-GB') : '?'}</td>
                            <td class="p-2">${escapeHtml(r.viewerEmail || r.viewerUid || '?')}</td>
                            <td class="p-2 font-semibold">${escapeHtml(r.viaRole || '?')}</td>
                            <td class="p-2">${escapeHtml(r.action || 'viewed')}</td>
                            <td class="p-2">${escapeHtml(r.projectTitle || r.projectId || '?')}</td>
                        </tr>`).join('')}
                    </tbody>
                </table>
            </div>`;

        listEl.innerHTML = html;
        if (typeof lucide !== 'undefined') lucide.createIcons();
    } catch (e) {
        console.error('[Audit] showRoleAuditLog error:', e);
        listEl.innerHTML = `<div class="p-8 bg-red-50 rounded-xl border border-red-200 text-center text-red-600 text-sm">${escapeHtml(e.message)}</div>`;
    }
};

// ─── Role requests: QIP Lead and Clinical Supervisor (Master Admin) ──────────
// Anyone can tick these roles. When they do, they are asked for their details
// (role-requests.js), which land here for the administrator to approve or
// reject. For a QIP Lead, approval switches on the department-wide view: the
// database rules allow it only when deptQIPLeads/{uid} exists, which only the
// master admin can write. A supervisor's role works without approval (they
// only ever see projects a trainee adds them to), so approving or rejecting a
// supervisor just records the decision and clears it from the list.
// Rejected requests drop off the list into a folded "Rejected" section.
async function fetchLeadApprovals() {
    const out = { rows: [], error: null };
    try {
        const [usersSnap, leadsSnap, requests] = await Promise.all([
            getDocs(collection(db, 'qipUsers')),
            getDocs(collection(db, 'deptQIPLeads')),
            fetchRoleRequests(db)
        ]);
        const approvedLeads = {};
        leadsSnap.forEach(d => { approvedLeads[d.id] = d.data() || {}; });
        const profiles = {};
        usersSnap.forEach(d => { profiles[d.id] = d.data() || {}; });
        const seen = new Set();
        const add = (uid, role, req) => {
            const key = uid + '_' + role;
            if (seen.has(key)) return;
            seen.add(key);
            const p = profiles[uid] || approvedLeads[uid] || {};
            const leadApproval = role === 'qip_lead' ? approvedLeads[uid] : null;
            const status = leadApproval ? 'approved'
                : req && req.status === 'rejected' ? 'rejected'
                : req && req.status === 'approved' && role === 'supervisor' ? 'approved'
                : 'pending';
            out.rows.push({
                uid, role, req, status,
                name: (req && req.fullName) || p.displayName || '',
                email: (req && req.email) || p.email || '',
                askedAt: (req && (req.updatedAtIso || req.createdAtIso)) || '',
                approvedAt: leadApproval ? leadApproval.approvedAt : (req && req.status === 'approved' ? req.decidedAtIso : ''),
                department: leadApproval ? (leadApproval.department || '') : '',
                departmentName: leadApproval ? (leadApproval.departmentName || '') : ''
            });
        };
        Object.entries(requests).forEach(([id, r]) => {
            if (r && r.uid && REQUEST_ROLES.includes(r.role)) add(r.uid, r.role, r);
        });
        // QIP Lead claims made before details were collected, and approved
        // leads with no request, still need Approve / Reject / Revoke.
        Object.entries(profiles).forEach(([uid, u]) => {
            if ((u.roles || []).includes('qip_lead')) add(uid, 'qip_lead', null);
        });
        Object.keys(approvedLeads).forEach(uid => add(uid, 'qip_lead', null));
    } catch (e) {
        console.warn('[Approvals] could not load role requests:', e);
        out.error = e;
    }
    return out;
}

// The number of requests still waiting for a decision, shown on the admin bar
// button and as a banner at the top of the Admin dashboard.
async function refreshLeadRequestCount() {
    if (!state.isMasterAdmin) return;
    const a = await fetchLeadApprovals();
    const waiting = a.error ? 0 : a.rows.filter(r => r.status === 'pending').length;
    const badge = document.getElementById('admin-lead-requests-count');
    if (badge) {
        badge.textContent = String(waiting);
        badge.classList.toggle('hidden', waiting === 0);
    }
    const banner = document.getElementById('admin-lead-requests');
    if (!banner) return;
    banner.innerHTML = waiting === 0 ? '' : `
        <div class="mb-6 p-4 bg-amber-50 border border-amber-300 rounded-xl flex flex-col sm:flex-row sm:items-center gap-3">
            <div class="flex-1 text-sm text-amber-900">
                <span class="font-bold">${waiting} role request${waiting !== 1 ? 's' : ''} waiting for a decision.</span>
                An approved QIP Lead sees the projects in the department you choose for them.
            </div>
            <button type="button" onclick="window.showRoleAuditLog()" class="bg-amber-600 hover:bg-amber-500 text-white text-sm font-bold px-4 py-2 rounded-lg whitespace-nowrap">Review requests</button>
        </div>`;
}

function leadApprovalsHTML(a) {
    const intro = '<p class="text-xs text-slate-500 mb-2">Anyone can tick the QIP Lead or Clinical Supervisor role, and is then asked for their details. Approving a QIP Lead asks you which department they cover; they then see the projects trainees have put in that department (unless a trainee hides theirs). A supervisor only ever sees projects a trainee adds them to, so approving or rejecting one just clears it from this list. Rejected requests disappear from the list (they are kept in the folded section at the bottom in case you need to undo).</p>';
    if (a.error) {
        return `<h3 class="font-bold text-slate-800 mb-2">Role requests</h3>${intro}
            <div class="p-4 mb-8 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-900">Could not load the requests. This usually means the database rules in firestore.rules (in the repository) have not been published in the Firebase console yet.</div>`;
    }
    const byDate = (x, y) => (y.askedAt || '').localeCompare(x.askedAt || '') || (x.email || '').localeCompare(y.email || '');
    const pending = a.rows.filter(r => r.status === 'pending').sort(byDate);
    const approved = a.rows.filter(r => r.status === 'approved').sort(byDate);
    const rejected = a.rows.filter(r => r.status === 'rejected').sort(byDate);
    const roleChip = role => role === 'qip_lead'
        ? '<span class="inline-block bg-indigo-100 text-indigo-700 font-semibold px-2 py-0.5 rounded-full">QIP Lead</span>'
        : '<span class="inline-block bg-teal-100 text-teal-700 font-semibold px-2 py-0.5 rounded-full">Supervisor</span>';
    const when = iso => iso ? escapeHtml(formatUkDate(String(iso).slice(0, 10)) || '') : '';
    const who = r => `<div class="font-semibold text-slate-800">${escapeHtml(r.name || '—')}</div>
        <div class="text-slate-500 break-all">${escapeHtml(r.email || '—')}</div>
        <div class="font-mono text-[10px] text-slate-400 break-all">${escapeHtml(r.uid)}</div>`;
    const btn = (label, uid, role, action, cls) =>
        `<button type="button" onclick="window.decideRoleRequest(${jsArg(uid)}, ${jsArg(role)}, ${jsArg(action)})" class="${cls}">${label}</button>`;
    const approveBtn = r => btn('Approve', r.uid, r.role, 'approve', 'bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold px-3 py-1.5 rounded-lg');
    const rejectBtn = r => btn('Reject', r.uid, r.role, 'reject', 'bg-white border border-red-300 text-red-600 hover:bg-red-50 text-xs font-bold px-3 py-1.5 rounded-lg');
    const table = (rows, empty, actions, statusCell) => `
        <div class="overflow-x-auto mb-4">
            <table class="w-full text-xs bg-white rounded-xl border border-slate-200 overflow-hidden">
                <thead class="bg-slate-50 text-slate-500 uppercase text-[10px]">
                    <tr><th class="p-2 text-left">Who</th><th class="p-2 text-left">Asked for</th><th class="p-2 text-left">Their details</th><th class="p-2 text-left">${statusCell ? 'Decision' : 'Sent'}</th><th class="p-2"></th></tr>
                </thead>
                <tbody>
                    ${rows.length === 0 ? `<tr><td colspan="5" class="p-4 text-center text-slate-400 italic">${empty}</td></tr>` : rows.map(r => `
                    <tr class="border-t border-slate-100 align-top">
                        <td class="p-2">${who(r)}</td>
                        <td class="p-2 whitespace-nowrap">${roleChip(r.role)}</td>
                        <td class="p-2 space-y-0.5">${requestDetailsHTML(r.req)}</td>
                        <td class="p-2 whitespace-nowrap">${statusCell ? statusCell(r) : when(r.askedAt)}</td>
                        <td class="p-2 text-right whitespace-nowrap space-x-1">${actions(r)}</td>
                    </tr>`).join('')}
                </tbody>
            </table>
        </div>`;
    return `<h3 class="font-bold text-slate-800 mb-2">Role requests</h3>${intro}
        <h4 class="font-semibold text-amber-800 text-sm mt-3 mb-1">Waiting for a decision (${pending.length})</h4>
        ${table(pending, 'Nothing waiting.', r => approveBtn(r) + rejectBtn(r))}
        <h4 class="font-semibold text-emerald-700 text-sm mt-3 mb-1">Approved (${approved.length})</h4>
        ${table(approved, 'No approved requests yet.',
            r => r.role === 'qip_lead'
                ? `<button type="button" onclick="window.setLeadDepartment(${jsArg(r.uid)})" class="text-xs font-bold text-indigo-600 hover:text-indigo-700 underline">${r.department ? 'Change department' : 'Set department'}</button> ` + btn('Revoke', r.uid, r.role, 'reject', 'text-xs font-bold text-red-600 hover:text-red-700 underline')
                : '',
            r => `<span class="text-emerald-600 font-semibold">Approved</span> <span class="text-slate-400">${when(r.approvedAt)}</span>`
                + (r.role === 'qip_lead' ? `<div class="mt-0.5">${r.department ? escapeHtml(r.departmentName || r.department) : '<span class="text-amber-700 font-semibold">No department set: sees nothing yet</span>'}</div>` : ''))}
        <details class="mb-8">
            <summary class="cursor-pointer text-sm font-semibold text-slate-500 mt-3 mb-1">Rejected or revoked (${rejected.length})</summary>
            ${table(rejected, 'None.',
                r => btn('Undo', r.uid, r.role, 'undo', 'text-xs font-bold text-slate-600 hover:text-slate-800 underline'),
                r => `<span class="text-red-500 font-semibold">Rejected</span> <span class="text-slate-400">${when(r.req && r.req.decidedAtIso)}</span>`)}
        </details>`;
}

// Asks the admin which department a QIP Lead covers: pick one, or type a
// new name to add it. Calls onChosen({ id, name }).
async function chooseDepartment(title, suggestion, current, submitLabel, onChosen) {
    const depts = await fetchDepartments();
    const fields = [];
    if (depts.length) fields.push({ id: 'dept', label: 'Department', type: 'select', value: current || '',
        options: [{ value: '', label: '— Add a new department (type its name below) —' }, ...depts.map(d => ({ value: d.id, label: d.name }))] });
    fields.push({ id: 'newName', label: depts.length ? 'Or a new department' : 'Department', placeholder: 'e.g. Emergency Department, Queen Elizabeth Hospital Birmingham',
        hint: depts.length ? 'Only used when "Add a new department" is chosen above.' : 'No departments yet: this one will be added.', value: depts.length ? '' : (suggestion || '') });
    showInputModal(title, fields, async (data) => {
        try {
            let chosen = data.dept ? depts.find(d => d.id === data.dept) : null;
            if (!chosen) {
                if (!data.newName) { showToast('Choose a department or type a new one.', 'error'); return; }
                chosen = await createDepartment(data.newName);
            }
            if (chosen) await onChosen(chosen);
        } catch (e) {
            console.warn('[Departments] could not save:', e);
            showToast(e?.code === 'permission-denied'
                ? 'Not saved: publish the rules in firestore.rules in the Firebase console first.'
                : 'Could not save the department. Check your connection and try again.', 'error');
        }
    }, submitLabel);
}

function requestedDepartmentHint(req) {
    return req ? [req.department, req.hospital].map(x => (x || '').trim()).filter(Boolean).join(', ').slice(0, 200) : '';
}

// Sets or changes the department of an already-approved QIP Lead.
window.setLeadDepartment = async function(uid) {
    if (!state.isMasterAdmin || !db || !uid) return;
    const cur = await getDoc(doc(db, 'deptQIPLeads', uid)).then(s => s.exists() ? s.data() : null).catch(() => null);
    if (!cur) { showToast('That account is no longer an approved QIP Lead.', 'error'); return; }
    const req = await getDoc(doc(db, 'roleRequests', `${uid}_qip_lead`)).then(s => s.exists() ? s.data() : null).catch(() => null);
    chooseDepartment(`Department for ${cur.displayName || cur.email || 'this QIP Lead'}`, requestedDepartmentHint(req), cur.department || '', 'Save', async (dept) => {
        await setDoc(doc(db, 'deptQIPLeads', uid), { ...cur, department: dept.id, departmentName: dept.name });
        showToast(`Saved: they will see projects in ${dept.name} the next time they open the QIP Lead view.`, 'success');
        window.showRoleAuditLog();
    });
};

// action: 'approve' | 'reject' (also Revoke for an approved lead) | 'undo'
// (back to waiting). Approving a QIP Lead first asks which department they
// cover, then writes deptQIPLeads/{uid}; rejecting or revoking one removes it.
window.decideRoleRequest = async function(uid, role, action, dept) {
    if (!state.isMasterAdmin || !db || !uid || !REQUEST_ROLES.includes(role)) return;
    if (role === 'qip_lead' && action === 'approve' && !dept) {
        const req = await getDoc(doc(db, 'roleRequests', `${uid}_${role}`)).then(s => s.exists() ? s.data() : null).catch(() => null);
        const who = (req && (req.fullName || req.email)) || 'this QIP Lead';
        chooseDepartment(`Approve ${who}: which department?`, requestedDepartmentHint(req), '', 'Approve', chosen => window.decideRoleRequest(uid, role, action, chosen));
        return;
    }
    try {
        const uSnap = await getDoc(doc(db, 'qipUsers', uid)).catch(() => null);
        const u = uSnap && uSnap.exists() ? uSnap.data() : {};
        const req = await getDoc(doc(db, 'roleRequests', `${uid}_${role}`)).then(s => s.exists() ? s.data() : null).catch(() => null);
        const email = (req && req.email) || u.email || '';
        const displayName = (req && req.fullName) || u.displayName || '';
        const status = action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'pending';
        const wasApproved = role === 'qip_lead'
            && await getDoc(doc(db, 'deptQIPLeads', uid)).then(s => s.exists()).catch(() => false);
        if (role === 'qip_lead') {
            if (action === 'approve') {
                await setDoc(doc(db, 'deptQIPLeads', uid), { email, displayName, approvedAt: new Date().toISOString(), department: dept.id, departmentName: dept.name });
            } else {
                await deleteDoc(doc(db, 'deptQIPLeads', uid));
            }
        }
        await decideRoleRequest(db, uid, role, status, state.currentUser?.email || '', { email, displayName });
        if (action !== 'undo') {
            logRoleAuditEvent(db, {
                uid, email, displayName, role,
                action: action === 'approve' ? 'approved' : wasApproved ? 'revoked' : 'rejected',
                source: 'admin'
            });
        }
        refreshLeadRequestCount();
        const name = ROLE_NAMES[role];
        showToast(action === 'approve'
            ? (role === 'qip_lead' ? `Approved: they will see projects in ${dept.name} the next time they open the QIP Lead view.` : `${name} request approved.`)
            : action === 'reject'
            ? (role === 'qip_lead' ? `${wasApproved ? 'Revoked' : 'Rejected'}: removed from the list. They see only projects a trainee has shared with them.` : `${name} request rejected and removed from the list.`)
            : 'Moved back to waiting for a decision.', 'success');
        window.showRoleAuditLog();
    } catch (e) {
        console.warn('[Approvals] could not save:', e);
        showToast(e?.code === 'permission-denied'
            ? 'Not saved: publish the rules in firestore.rules in the Firebase console first.'
            : 'Could not save the decision. Check your connection and try again.', 'error');
    }
};

// Admin accounts can also own QIPs: this switches between the read-only Admin
// view and the normal app. A reload starts the chosen mode cleanly.
window.setAdminMode = function(mode) {
    if (!state.isAdminAccount) return;
    if (mode === 'own') safeStorage.set('qip_admin_mode', 'own');
    else safeStorage.remove('qip_admin_mode');
    window.location.reload();
};

window.showMasterAdminProjects = function() {
    document.getElementById('admin-bar-audit-btn')?.classList.remove('hidden');
    document.getElementById('admin-bar-lead-requests-btn')?.classList.remove('hidden');
    document.getElementById('admin-bar-projects-btn')?.classList.add('hidden');
    loadMasterAdminDashboard();
};

window.adminViewProject = async function(uid, projectId) {
    if (!state.isMasterAdmin) return;
    try {
        const snap = await getDoc(doc(db, `users/${uid}/projects`, projectId));
        if (!snap.exists()) { showToast('Project not found', 'error'); return; }

        const data = normaliseProjectData(snap.data());
        leaveProjectContext();
        state.projectData = data;
        state.currentProjectId = projectId;
        state.isReadOnly = true;
        state.isLeadViewing = false;
        resetHistory(null);
        showReadOnlyBanner(data.meta?.title || 'Untitled', 'admin');
        // Logged like QIP Lead / Supervisor / share-link views, so admin access is visible too.
        logProjectAccessEvent(db, {
            viewerUid: state.currentUser?.uid,
            viewerEmail: state.currentUser?.email,
            viaRole: 'master_admin',
            ownerUid: uid,
            projectId,
            projectTitle: data.meta?.title || 'Untitled QIP',
            action: 'viewed'
        });

        const headerTitle = document.getElementById('project-header-title');
        if (headerTitle) headerTitle.textContent = (data.meta?.title || 'Untitled') + ' \u2014 Admin View';

        const topBar = document.getElementById('top-bar');
        if (topBar) topBar.classList.remove('hidden');

        window.router('dashboard');
        showToast('Admin: read-only project view', 'info');
    } catch (e) {
        showToast('Failed to open project: ' + e.message, 'error');
    }
};

// ─────────────────────────────────────────────────────────────────────────────
// ROLE MANAGEMENT — load and toggle roles in Settings modal
// ─────────────────────────────────────────────────────────────────────────────
async function loadRolesIntoSettings() {
    const container = document.getElementById('settings-roles-container');
    if (!container || !state.currentUser || !db) return;

    container.innerHTML = '<p class="text-xs text-slate-400 italic">Loading...</p>';

    try {
        const snap = await getDoc(doc(db, 'qipUsers', state.currentUser.uid));
        const currentRoles = snap.exists() ? (snap.data().roles || []) : [];

        const roleOptions = [
            { key: 'trainee',   label: 'Trainee',                icon: 'user',             desc: 'Manage your own QIP projects' },
            { key: 'supervisor', label: 'Clinical Supervisor',   icon: 'user-check',        desc: 'Review & sign off trainees\' projects' },
            { key: 'qip_lead',   label: 'Departmental QIP Lead', icon: 'layout-dashboard',  desc: 'Dashboard of all department QIPs' }
        ];

        const activeCount = currentRoles.length;
        container.innerHTML = roleOptions.map(ro => {
            const active = currentRoles.includes(ro.key);
            const isLastRole = active && activeCount === 1;
            const removeStyle = isLastRole
                ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                : 'bg-rcem-purple text-white border-rcem-purple hover:bg-indigo-700';
            return `
                <div class="flex items-center justify-between bg-slate-50 rounded-lg px-3 py-2.5 gap-3">
                    <div class="flex items-center gap-2 min-w-0">
                        <i data-lucide="${ro.icon}" class="w-4 h-4 text-rcem-purple flex-shrink-0"></i>
                        <div class="min-w-0">
                            <p class="text-xs font-medium text-slate-700 truncate">${ro.label}</p>
                            <p class="text-[11px] text-slate-400 truncate">${ro.desc}</p>
                        </div>
                    </div>
                    <button onclick="window.toggleSettingsRole('${ro.key}', this)"
                            data-active="${active}"
                            ${isLastRole ? 'title="You must keep at least one role"' : ''}
                            class="flex-shrink-0 px-3 py-1 rounded-lg text-xs font-semibold border transition-all ${active
                                ? removeStyle
                                : 'bg-white text-slate-600 border-slate-300 hover:border-rcem-purple hover:text-rcem-purple'}">
                        ${active ? 'Remove' : 'Add'}
                    </button>
                </div>`;
        }).join('');

        if (typeof lucide !== 'undefined') lucide.createIcons({ nodes: [container] });
    } catch (e) {
        container.innerHTML = '<p class="text-xs text-red-500">Could not load roles</p>';
        console.warn('[Settings] loadRolesIntoSettings error:', e);
    }
}

window.toggleSettingsRole = async function(role, btnEl) {
    if (!state.currentUser || !db) return;
    const wasActive = btnEl.dataset.active === 'true';

    try {
        const snap = await getDoc(doc(db, 'qipUsers', state.currentUser.uid));
        let roles = snap.exists() ? (snap.data().roles || []) : [];

        if (wasActive) {
            // Prevent removing the last role
            if (roles.filter(r => r !== role).length === 0) {
                showToast('You must keep at least one role on your account.', 'error');
                return;
            }
            roles = roles.filter(r => r !== role);
        } else {
            if (!roles.includes(role)) roles.push(role);
        }

        await setDoc(doc(db, 'qipUsers', state.currentUser.uid), {
            email: state.currentUser.email || '',
            roles
        }, { merge: true });

        // Audit trail: log every role add/remove made from Settings, same reason
        // as the registration-time logging above. Best-effort, non-blocking.
        logRoleAuditEvent(db, {
            uid: state.currentUser.uid,
            email: state.currentUser.email || '',
            displayName: state.currentUser.displayName || '',
            role,
            action: wasActive ? 'removed' : 'added',
            source: 'settings'
        });

        // Adding Supervisor / QIP Lead asks for the person's details; removing
        // it withdraws the request so it leaves the administrator's list.
        if (wasActive) withdrawRoleRequest(db, state.currentUser.uid, role);
        else askForRoleDetails(state.currentUser, [role]);
        // Giving up the QIP Lead role also ends the department-wide access,
        // which comes from the administrator's approval, not from the role
        // ticked here (25 Dec 2026 review, B4).
        if (wasActive && role === 'qip_lead') {
            try { await deleteDoc(doc(db, 'deptQIPLeads', state.currentUser.uid)); }
            catch (e) { console.warn('[Roles] could not remove the QIP Lead approval:', e); }
        }

        // Refresh the role list UI
        await loadRolesIntoSettings();
        showToast(`Role ${wasActive ? 'removed' : 'added'}`, 'success');
    } catch (e) {
        showToast('Failed to update roles: ' + e.message, 'error');
    }
};

// ==========================================
// PROJECT ACCESS — Supervisor & QIP Lead
// ==========================================

// Only the project's owner, in their own project, can change who has access.
// Taking someone off a project only ends their access once their invite is
// gone from the database, which needs a connection.
function canRemoveAccessNow() {
    if (navigator.onLine === false) {
        showToast('You are offline. Reconnect to remove access, so it ends straight away.', 'error');
        return false;
    }
    return true;
}

// Takes one email off the open project's supervisor or QIP Lead list. Looked
// up afresh by email, because a live update can swap the project for a new
// copy while the invite is being removed.
function dropFromAccessList(listName, entry) {
    const list = state.projectData && state.projectData[listName];
    if (!Array.isArray(list)) return;
    const emailOf = x => String((x && typeof x === 'object' ? x.email : x) || '').trim().toLowerCase();
    const target = emailOf(entry);
    for (let i = list.length - 1; i >= 0; i--) if (emailOf(list[i]) === target) list.splice(i, 1);
}

function canManageAccess() {
    if (state.isReadOnly || state.isSupervisorViewing || state.isLeadViewing || state.isDemoMode) {
        showToast("Only the project's owner can change who has access.", 'error');
        return false;
    }
    return true;
}

function loadProjectAccessIntoSettings() {
    const supervisors = state.projectData?.supervisors || [];
    const leads = state.projectData?.qipLeads || [];

    const supList = document.getElementById('settings-supervisor-list');
    if (supList) {
        supList.innerHTML = supervisors.length === 0
            ? '<p class="text-xs text-slate-400 italic">No supervisor added yet</p>'
            : supervisors.map((s, i) => `
                <div class="flex items-center justify-between bg-teal-50 border border-teal-100 rounded-lg px-3 py-1.5">
                    <span class="text-xs text-slate-700 font-medium">${escapeHtml(String(s.email || s))}</span>
                    <button onclick="window.removeSettingsSupervisor(${i})" class="text-slate-300 hover:text-red-500 ml-2" title="Remove">
                        <i data-lucide="x" class="w-3 h-3"></i>
                    </button>
                </div>`).join('');
    }

    const leadList = document.getElementById('settings-lead-list');
    if (leadList) {
        leadList.innerHTML = leads.length === 0
            ? '<p class="text-xs text-slate-400 italic">No QIP Lead added yet</p>'
            : leads.map((l, i) => `
                <div class="flex items-center justify-between bg-indigo-50 border border-indigo-100 rounded-lg px-3 py-1.5">
                    <span class="text-xs text-slate-700 font-medium">${escapeHtml(String(l.email || l))}</span>
                    <button onclick="window.removeSettingsLead(${i})" class="text-slate-300 hover:text-red-500 ml-2" title="Remove">
                        <i data-lucide="x" class="w-3 h-3"></i>
                    </button>
                </div>`).join('');
    }

    if (typeof lucide !== 'undefined') lucide.createIcons();
}

// Shared by Settings → Project access and the box on the SLO 11 Sign-off page.
// Returns true once the supervisor is listed on the project.
async function addSupervisorByEmail(rawEmail) {
    const email = String(rawEmail || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showToast('Please enter a valid email address', 'error'); return false;
    }
    if (!state.projectData || !state.currentProjectId || !state.currentUser) {
        showToast('No project loaded', 'error'); return false;
    }
    if (!canManageAccess()) return false;
    if (email === String(state.currentUser.email || '').trim().toLowerCase()) {
        showToast('That is your own email. A project cannot be signed off by its owner: add your supervisor\'s email instead.', 'error'); return false;
    }
    if (!state.projectData.supervisors) state.projectData.supervisors = [];
    if (state.projectData.supervisors.some(s => (s.email || s) === email)) {
        showToast('That email is already listed as a supervisor', 'info'); return false;
    }

    // Write the invite so the supervisor sees this project when they sign in
    // (and so the database lets them sign it off). Only list them on the
    // project once that has worked.
    try {
        await writeInvite(db, SUPERVISOR_INVITES, email, {
            ownerUid: state.currentUser.uid,
            projectId: state.currentProjectId,
            projectTitle: state.projectData.meta?.title || 'Untitled QIP',
            traineeName: state.currentUser.displayName || state.currentUser.email,
            // Only a confirmed address is passed on (the database refuses any
            // other), so a supervisor can trust the email shown on the card.
            traineeEmail: state.currentUser.emailVerified ? state.currentUser.email : ''
        });
    } catch (e) {
        console.warn('[Access] supervisor invite write failed:', e);
        showToast("Couldn't add that supervisor — please check your connection and try again.", 'error');
        return false;
    }

    state.projectData.supervisors.push({ email, addedAt: new Date().toISOString() });
    window.saveData();
    loadProjectAccessIntoSettings();
    // No email is sent — the supervisor sees the project when they sign in.
    showToast(`Supervisor added. ${email} will see this project when they sign in with that email.`, 'success');
    return true;
}

// Re-draw the supervisor box on the SLO 11 Sign-off page (does nothing if
// that page isn't on screen), so it shows the change straight away.
function refreshSignOffPageIfOpen() {
    // The whole page, not just the list: the status line and the "Ask for a
    // review" box depend on whether a supervisor is listed (B7).
    const page = document.getElementById('view-supervisor');
    if (page && !page.classList.contains('hidden')) renderSupervisorDashboard();
    else renderSignOffSupervisors();
}

window.addSupervisorFromSettings = async function() {
    const input = document.getElementById('settings-supervisor-email');
    if (await addSupervisorByEmail(input?.value)) {
        if (input) input.value = '';
        refreshSignOffPageIfOpen();
    }
};

window.addSupervisorFromSignOff = async function() {
    const input = document.getElementById('slo11-supervisor-email');
    if (await addSupervisorByEmail(input?.value)) refreshSignOffPageIfOpen();
};

window.removeSettingsSupervisor = async function(index) {
    if (!canManageAccess()) return;
    const supervisors = state.projectData?.supervisors || [];
    const removed = supervisors[index];
    if (!removed || !canRemoveAccessNow()) return;
    const email = String(removed.email || removed);
    const go = await new Promise(resolve => window.showConfirmDialog(
        `Remove ${email} as a supervisor? They will no longer be able to open, comment on or sign off this project. No email is sent to them.`,
        () => resolve(true), 'Remove', 'Remove supervisor'));
    if (!go) return;
    // The invite goes first: the database rules go by it, so only once it
    // is gone can this person no longer open (or sign off) the project.
    if (!(await deleteInvite(db, SUPERVISOR_INVITES, removed.email || removed, state.currentUser?.uid, state.currentProjectId))) {
        showToast('Could not remove that supervisor: they still have access. Check your connection and try again.', 'error');
        return;
    }
    dropFromAccessList('supervisors', removed);
    window.saveData();
    loadProjectAccessIntoSettings();
    refreshSignOffPageIfOpen();
    showToast('Supervisor removed', 'info');
};

window.addLeadFromSettings = async function() {
    const input = document.getElementById('settings-lead-email');
    const email = (input?.value || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showToast('Please enter a valid email address', 'error'); return;
    }
    if (!state.projectData || !state.currentProjectId || !state.currentUser) {
        showToast('No project loaded', 'error'); return;
    }
    if (!canManageAccess()) return;
    if (email === String(state.currentUser?.email || '').toLowerCase()) { showToast('That is your own email address. Add your department\'s QIP Lead instead.', 'error'); return; }
    if (!state.projectData.qipLeads) state.projectData.qipLeads = [];
    if (state.projectData.qipLeads.some(l => l.email === email)) {
        showToast('That email is already listed as a QIP Lead', 'info'); return;
    }
    const ok = await addQIPLeadToProject(
        db, state.currentUser.uid, state.currentProjectId, email,
        state.currentUser.displayName || state.currentUser.email,
        state.projectData.meta?.title || 'Untitled QIP'
    );
    if (ok) {
        state.projectData.qipLeads.push({ email, addedAt: new Date().toISOString() });
        window.saveData();
        if (input) input.value = '';
        loadProjectAccessIntoSettings();
    }
};

window.removeSettingsLead = async function(index) {
    if (!canManageAccess()) return;
    const leads = state.projectData?.qipLeads || [];
    const removed = leads[index];
    if (!removed || !canRemoveAccessNow()) return;
    window.showConfirmDialog(`Remove ${removed.email || removed} as QIP Lead? They will no longer be able to open this project.`, async () => {
        if (!(await removeQIPLeadFromProject(db, state.currentUser?.uid, state.currentProjectId, removed.email || removed))) return;
        dropFromAccessList('qipLeads', removed);
        window.saveData();
        loadProjectAccessIntoSettings();
    }, 'Remove', 'Remove QIP Lead');
};

// Check if logged-in user is a supervisor for any projects
// A supervisor with no projects of their own starts in the Supervisor view, not
// on an empty "create your first QIP" page. Once per visit, and only if they
// have not begun something else.
// My Projects also asks supervisors and leads to confirm their email address.
function showVerifyBoxOnProjects() {
    const box = document.getElementById('projects-verify-email');
    if (box) box.innerHTML = state.supervisorHasRole || state.isQIPLead ? window.emailVerifyBannerHtml() : '';
}

let supStartDone = false;
function startInSupervisorView() {
    if (supStartDone || !state.supervisorHasRole || state._ownProjectCount !== 0) return;
    const inner = document.getElementById('project-list-inner');
    if (state.projectData || !inner || inner.offsetWidth === 0) { supStartDone = true; return; }
    const dialogOpen = [...document.querySelectorAll('div.fixed.inset-0')].some(el => el.id !== 'loading-overlay' && el.offsetWidth > 0);
    if (dialogOpen) return; // asked again when the role form is closed
    supStartDone = true;
    openRoleOverview('supervisor');
}

let supCheckSeq = 0;
async function checkSupervisorStatus() {
    if (!state.currentUser || !db || state.isDemoMode) return;
    // Registration checks twice (before and after the roles are saved): only
    // the latest answer counts, whichever arrives last.
    const seq = ++supCheckSeq;
    try {
        const email = state.currentUser.email?.toLowerCase();
        if (!email) return;
        const hasSupervisorRole = (await readUserRoles(state.currentUser, 'Supervisor')).includes('supervisor');
        const invites = await readInvites(db, SUPERVISOR_INVITES, email);
        if (seq !== supCheckSeq) return;
        state.supervisorHasRole = hasSupervisorRole || invites.length > 0;
        showVerifyBoxOnProjects();
        updateRoleButtons();

        const supHomeBtn = document.getElementById('sidebar-supervisor-home');
        const navBtn = document.getElementById('nav-supervisor-overview');
        const badge = document.getElementById('supervisor-badge');
        if (!hasSupervisorRole && invites.length === 0) {
            // Role removed since last visit: clear the cache. The sidebar button
            // stays, so the view (which explains how to get access) is reachable.
            safeStorage.remove('rcem_is_supervisor');
            [navBtn, badge].forEach(el => el && el.classList.add('hidden'));
            const lbl = document.getElementById('sidebar-supervisor-home-label');
            if (lbl) lbl.textContent = 'Supervisor Overview';
            if (supHomeBtn) supHomeBtn.classList.remove('hidden');
            state.supervisorProjects = [];
            rerenderOverviewIfShowing('supervisor');
            return;
        }
        safeStorage.set('rcem_is_supervisor', '1');

        // The same project can be invited twice (re-added supervisor) — show it once.
        const seen = new Set();
        const unique = invites.filter(p => {
            const k = p.ownerUid + '/' + p.projectId;
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
        });
        const enriched = await enrichInvitedProjects(unique, SUPERVISOR_INVITES, email);
        if (seq !== supCheckSeq) return;
        state.supervisorProjects = enriched;
        state._supRefreshedAt = new Date().toISOString();

        const pending = enriched.filter(p => !p._unavailable && !p._signedOff).length;
        const asked = enriched.filter(p => p._reviewAskedAt).length;
        const badgeText = document.getElementById('supervisor-badge-text');
        if (badge) badge.classList.remove('hidden');
        if (badgeText) {
            badgeText.textContent = enriched.length > 0
                ? `You are supervising ${enriched.length} QIP project${enriched.length !== 1 ? 's' : ''}` + (asked ? `, ${asked} waiting for your review` : pending ? `, ${pending} not yet signed off` : ', all signed off')
                : 'Clinical Supervisor — no projects have been shared with you yet'
                    + ((state.currentUser && !state.isDemoMode && !state.currentUser.emailVerified) ? ' (confirm your email address to see shared projects)' : '');
        }
        if (navBtn) navBtn.classList.remove('hidden');
        if (supHomeBtn) supHomeBtn.classList.remove('hidden');
        const supHomeLbl = document.getElementById('sidebar-supervisor-home-label');
        if (supHomeLbl) supHomeLbl.textContent = asked ? `Supervisor Overview (${asked} to review)` : enriched.length > 0 ? `Supervisor Overview (${enriched.length})` : 'Supervisor Overview';
        if (typeof lucide !== 'undefined') lucide.createIcons();
        rerenderOverviewIfShowing('supervisor');
        startInSupervisorView();
    } catch (e) {
        console.warn('[Supervisor] checkSupervisorStatus error:', e);
    }
}

// Called from sidebar, nav, or the projects-page banner to show the Supervisor Overview dashboard
window.showSupervisorOverview = function() { openRoleOverview('supervisor'); };

// ─── Email check for supervisor / QIP Lead invites ──────────────────────────
// Invites are matched by email, so an account made with email + password must
// prove the address first (Google accounts already have). Until then the
// database refuses invites, and the overviews show this box.
window.emailVerifyBannerHtml = function() {
    const u = state.currentUser;
    if (!u || state.isDemoMode || u.emailVerified) return '';
    return `
        <div class="bg-amber-50 border border-amber-300 text-amber-900 rounded-xl p-4 mb-4 text-sm">
            <p class="font-bold mb-1">Confirm your email address</p>
            <p class="mb-3">If you supervise trainees, you won't see their projects until you do. Trainees share projects with an email address, so we need to know <strong>${escapeHtml(u.email || '')}</strong> is yours. We have sent you a link; check your junk folder too.</p>
            <div class="flex flex-wrap gap-2">
                <button onclick="window.sendVerifyEmail()" class="bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold px-3 py-2 rounded-lg">Send the link again</button>
                <button onclick="window.recheckEmailVerified()" class="bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 text-xs font-bold px-3 py-2 rounded-lg">I've clicked the link</button>
            </div>
        </div>`;
};
window.sendVerifyEmail = async function() {
    if (!state.currentUser) return;
    try {
        await sendEmailVerification(state.currentUser);
        showToast('Link sent to ' + state.currentUser.email, 'success');
    } catch (e) {
        showToast(e && e.code === 'auth/too-many-requests' ? 'A link was sent recently. Please wait a few minutes.' : 'Could not send the link: ' + (e.message || e), 'error');
    }
};
window.recheckEmailVerified = async function() {
    const u = state.currentUser;
    if (!u) return;
    try {
        await u.reload();
        if (!auth.currentUser || !auth.currentUser.emailVerified) { showToast('Not confirmed yet. Click the link in the email, then try again.', 'warning'); return; }
        state.currentUser = auth.currentUser;
        await auth.currentUser.getIdToken(true); // the database sees the new status
        showToast('Email confirmed', 'success');
        const shown = overviewContainer();
        const kind = shown && !shown.classList.contains('hidden') ? shown.dataset.overview : null;
        if (kind) await window.refreshRoleOverview(kind, { silent: true });
        else await checkSupervisorStatus();
    } catch (e) {
        showToast('Could not check: ' + (e.message || e), 'error');
    }
};

// Shared setup when a supervisor opens one of their supervised projects.
// Always loads a fresh copy so the supervisor reviews the trainee's latest work.
async function enterSupervisedProject(idx, action) {
    const p = (state.supervisorProjects || [])[idx];
    if (!p) return null;
    setBusy(true);
    const fresh = state.isDemoMode ? null : await fetchProjectDoc(p.ownerUid, p.projectId);
    setBusy(false);
    if (fresh) Object.assign(p, { _data: fresh, _unavailable: false, projectTitle: fresh.meta?.title || p.projectTitle, ...summariseProject(fresh) });
    if (!fresh && (p._unavailable || !p._data || Object.keys(p._data).length === 0)) {
        showToast('That project could not be loaded — it may have been deleted or the invite withdrawn.', 'error');
        return null;
    }
    const data = normaliseProjectData(cloneProjectData(fresh || p._data));

    leaveProjectContext();
    state.currentProjectId = p.projectId;
    state.supervisorTargetUid = p.ownerUid;
    state.projectData = data;
    rememberSupervisorBase(data.assessment);
    state._supConflictServer = null;
    state.isLeadViewing = true;
    state.isSupervisorViewing = true;
    state.isReadOnly = true;
    resetHistory(null);
    const topBar = document.getElementById('top-bar');
    if (topBar) topBar.classList.remove('hidden');
    // Audit trail: a Clinical/Educational Supervisor opening a trainee's project.
    logProjectAccessEvent(db, {
        viewerUid: state.currentUser?.uid,
        viewerEmail: state.currentUser?.email,
        viaRole: 'supervisor',
        ownerUid: p.ownerUid,
        projectId: p.projectId,
        projectTitle: data.meta?.title || p.projectTitle || 'Untitled QIP',
        action: action || 'viewed'
    });
    if (!fresh && !state.isDemoMode) showToast('Showing the last loaded copy — could not fetch the latest version.', 'warning');
    return p;
}

// "View Full Project" — browse the trainee's entire QIP read-only, across every tab
window.viewSupervisedProjectReadOnly = async function(idx) {
    const p = await enterSupervisedProject(idx, 'viewed');
    if (!p) return;
    const title = state.projectData.meta?.title || p.projectTitle || 'QIP';
    const headerTitle = document.getElementById('project-header-title');
    if (headerTitle) headerTitle.textContent = title + ' — Supervisor View';
    showReadOnlyBanner(title, 'supervisor');
    window.router('dashboard');
};

// "Review & Sign Off" — go straight to the SLO 11 assessment/sign-off form
window.reviewSupervisedProject = async function(idx) {
    const p = await enterSupervisedProject(idx, 'reviewed');
    if (!p) return;
    const title = state.projectData.meta?.title || p.projectTitle || 'QIP';
    const headerTitle = document.getElementById('project-header-title');
    if (headerTitle) headerTitle.textContent = title + ' — Supervisor Review';
    showReadOnlyBanner(title, 'supervisor');
    window.router('supervisor');
    document.getElementById('content-area')?.scrollTo(0, 0); // not wherever the list was scrolled to
};

window.returnFromSupervisorView = function() { openRoleOverview('supervisor'); };

// ── Phone/tablet navigation drawer ─────────────────────────────────────────
window.openMobileMenu = () => {
    const sidebar = document.getElementById('app-sidebar');
    if (!sidebar) return;
    sidebar.classList.remove('hidden');
    sidebar.classList.add('flex', 'fixed', 'inset-0', 'z-50', 'w-full');
    // A dialog while open: the page behind cannot be reached by Tab or a
    // screen reader (25 Dec 2026 review, E2).
    sidebar.setAttribute('role', 'dialog'); sidebar.setAttribute('aria-modal', 'true'); sidebar.setAttribute('aria-label', 'Menu');
    ['main-wrapper', 'phone-bar', 'skip-link'].forEach(id => document.getElementById(id)?.setAttribute('inert', ''));
    document.getElementById('mobile-menu-btn')?.setAttribute('aria-expanded', 'true');
    document.getElementById('mobile-menu-close')?.focus();
};
window.closeMobileMenu = () => {
    const sidebar = document.getElementById('app-sidebar');
    if (!sidebar || !sidebar.classList.contains('z-50')) return;
    sidebar.classList.add('hidden');
    sidebar.classList.remove('flex', 'fixed', 'inset-0', 'z-50', 'w-full');
    ['role', 'aria-modal', 'aria-label'].forEach(a => sidebar.removeAttribute(a));
    ['main-wrapper', 'phone-bar', 'skip-link'].forEach(id => document.getElementById(id)?.removeAttribute('inert'));
    const btn = document.getElementById('mobile-menu-btn');
    if (btn) { btn.setAttribute('aria-expanded', 'false'); btn.focus(); }
};
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.getElementById('app-sidebar')?.classList.contains('z-50')) window.closeMobileMenu();
});

// Jump to a field on another page (used by the charter's "Edit on …" links)
window.goToField = (view, id) => {
    window.router(view);
    setTimeout(() => {
        const el = document.getElementById(id);
        if (!el) return;
        // It may sit in a folded section of Define & Measure.
        const folded = el.offsetParent === null && el.closest('section')?.querySelector('[id^="cs-header-"]');
        if (folded) window.toggleChecklistSection(Number(folded.id.replace('cs-header-', '')));
        el.scrollIntoView({ behavior: (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'), block: 'center' });
        if (typeof el.focus === 'function') el.focus({ preventScroll: true });
    }, 150);
};
