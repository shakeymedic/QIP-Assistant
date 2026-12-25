// a3-export.js
// One-page A3 poster / summary: opens a print-ready landscape page.

import { state } from "./state.js";
import { loadExportLib } from "./export-libs.js";
import { chartImageDataUrl } from "./charts.js";
import { formatUkDate, todayLocalIso, pdsaDecision, PDSA_DECISION_LABELS } from "./project-metrics.js";
import { cutAtWord } from "./pptx-layout.js";
import { projectAuthor } from "./utils.js";

function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
    })[character]);
}

const say = (v) => String(v ?? '').trim();
const STATUS_WORDS = { 'not-started': 'Not started', 'in-progress': 'In progress', done: 'Done', completed: 'Done', complete: 'Done', active: 'In progress', planning: 'Planning', abandoned: 'Abandoned' };
const statusWord = (s) => STATUS_WORDS[say(s).toLowerCase()] || say(s) || 'Not started';

// "Change Idea 1" was the app's own filler, not something the trainee wrote.
function ideaTitle(idea) {
    const t = say(idea.title);
    if (t && !/^change idea \d+$/i.test(t)) return t;
    return say(idea.description) || say((idea.pdsaCycles || [])[0]?.title) || '';
}

function causes(data) {
    const out = [];
    const root = say(data.fivewhys?.rootCause);
    if (root) out.push(['Root cause (5 whys)', root]);
    (data.fishbone?.categories || []).forEach(cat => {
        const list = (cat?.causes || []).map(c => say(typeof c === 'string' ? c : c?.text)).filter(Boolean);
        if (cat?.text && list.length) out.push([cat.text, list.join('; ')]);
    });
    return out;
}

function actions(data) {
    if (Array.isArray(data.actionPlan) && data.actionPlan.length) return data.actionPlan.filter(a => a && say(a.action || a.objective));
    return (data.changeIdeas || []).map(idea => ({ action: ideaTitle(idea), byWhom: idea.byWhom, byWhen: idea.byWhen, status: idea.status })).filter(a => a.action);
}

async function captureFishboneImage() {
    if (!(await loadExportLib('html2canvas'))) return null;
    const offscreenId = 'a3-fishbone-capture-' + Date.now();
    const offscreen = document.createElement('div');
    offscreen.id = offscreenId;
    offscreen.style.position = 'fixed';
    offscreen.style.left = '-9999px';
    offscreen.style.top = '0';
    offscreen.style.width = '1100px';
    offscreen.style.height = '520px';
    offscreen.style.background = '#ffffff';
    document.body.appendChild(offscreen);
    try {
        const { renderTools } = await import('./charts.js');
        await renderTools(offscreenId, 'fishbone');
        await new Promise(r => setTimeout(r, 120));
        const canvas = await html2canvas(offscreen, { backgroundColor: '#ffffff', scale: 1.5, logging: false, useCORS: true, allowTaint: true });
        return canvas.toDataURL('image/png');
    } catch (e) {
        console.warn('Fishbone capture failed:', e);
        return null;
    } finally {
        document.body.removeChild(offscreen);
    }
}

// The logo as part of the page itself, so the new tab has nothing to fetch.
async function logoDataUrl() {
    try {
        const blob = await (await fetch('./logo.png')).blob();
        return await new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = fail; r.readAsDataURL(blob); });
    } catch (e) { return ''; }
}

// Builds the page with long text cut at `limit` characters (at a word).
function pageHtml(data, { logo, chart, fishbone, limit, maxCycles = 8 }) {
    const c = data.checklist || {}, charter = data.charter || {};
    const t = (v) => escapeHtml(cutAtWord(say(v), limit)).replace(/\n+/g, '<br>');
    const panel = (title, body, cls = '') => (body ? `<section class="panel ${cls}"><h2>${title}</h2>${body}</section>` : '');
    const p = (v) => (say(v) ? `<p>${t(v)}</p>` : '');
    const todo = (what) => `<p class="todo">Not written yet: ${what}</p>`;

    const team = (Array.isArray(data.teamMembers) && data.teamMembers.length ? data.teamMembers : (charter.team || [])).filter(m => m && say(m.name));
    const cycles = (Array.isArray(data.pdsa) ? data.pdsa : []).filter(Boolean);
    const measures = [['Outcome', c.outcome_measure], ['Process', c.process_measure], ['Balancing', c.balance_measure]].filter(m => say(m[1]));
    const why = causes(data);
    const todoList = actions(data);
    const dates = [charter.startDate && `Started ${formatUkDate(charter.startDate)}`, (charter.endDate || c.aim_date) && `Aim date ${formatUkDate(charter.endDate || c.aim_date)}`].filter(Boolean).join(' · ');
    const cycleTitle = (x, i) => (/^\s*(pdsa|cycle)\s*\d/i.test(say(x.title)) ? say(x.title) : `${i + 1}. ${say(x.title) || 'Untitled cycle'}`);

    return `
        <header>
            ${logo ? `<img src="${logo}" alt="EM Evidence">` : ''}
            <div class="grow">
                <h1>${escapeHtml(say(data.meta?.title) || 'Quality improvement project')}</h1>
                ${team.length ? `<p class="who">${team.map(m => escapeHtml(m.role ? `${say(m.name)} (${say(m.role)})` : say(m.name))).join(', ')}</p>` : (projectAuthor(data) ? `<p class="who">${escapeHtml(projectAuthor(data))}</p>` : '')}
                <p class="when">${['Quality improvement project summary', dates].filter(Boolean).map(escapeHtml).join(' · ')}</p>
            </div>
        </header>
        <div class="cols">
            <div>
                ${panel('The problem', p(c.problem_desc) || todo('the problem'))}
                ${panel('Aim', say(c.aim || charter.aim) ? `<p class="aim">${escapeHtml(say(c.aim || charter.aim)).replace(/\n+/g, '<br>')}</p>` : todo('the aim'), 'hl')}
                ${panel('How we measured it', measures.map(([l, v]) => `<p><strong>${l}:</strong> ${t(v)}</p>`).join(''))}
                ${panel('Why it was happening', why.filter(([l]) => !fishbone || /5 whys/.test(l)).map(([l, v]) => `<p><strong>${escapeHtml(l)}:</strong> ${t(v)}</p>`).join(''))}
                ${fishbone ? panel('Cause and effect (fishbone)', `<img class="fish" src="${fishbone}" alt="Fishbone diagram">`) : ''}
            </div>
            <div class="wide">
                ${panel('Results', `${chart ? `<img class="chart" src="${chart}" alt="Chart of the main measure">` : '<p class="todo">No chart yet: add data points on the Data page.</p>'}${p(c.results_analysis || c.results_text)}`)}
                ${panel('What we tested', cycles.length ? `<table><thead><tr><th>PDSA cycle</th><th>What we found</th><th>Decision</th></tr></thead><tbody>${cycles.slice(-maxCycles).map((x, i, shown) => `
                    <tr><td><strong>${t(cycleTitle(x, cycles.length - shown.length + i))}</strong>${x.startDate || x.start ? `<br>${escapeHtml(formatUkDate(x.startDate || x.start))}` : ''}</td><td>${t(x.study) || 'Not written yet'}</td><td>${PDSA_DECISION_LABELS[pdsaDecision(x)] || 'Not decided'}</td></tr>`).join('')}</tbody></table>${cycles.length > maxCycles ? `<p class="todo">+ ${cycles.length - maxCycles} earlier cycle${cycles.length - maxCycles > 1 ? 's' : ''}: see the full report.</p>` : ''}` : '')}
            </div>
            <div>
                ${panel('What we learnt', p(c.learning_points))}
                ${panel('Keeping it going', p(c.sustainability))}
                ${panel('Action plan', todoList.length ? `<table><thead><tr><th>Action</th><th>Who</th><th>By</th><th>Status</th></tr></thead><tbody>${todoList.map(a => `
                    <tr><td>${t(a.action || a.objective)}</td><td>${escapeHtml(say(a.byWhom)) || '–'}</td><td>${a.byWhen ? escapeHtml(formatUkDate(a.byWhen)) : '–'}</td><td>${escapeHtml(statusWord(a.status))}</td></tr>`).join('')}</tbody></table>` : '')}
            </div>
        </div>
        <footer><span>Made with QIP Assist by EM Evidence</span><span>${escapeHtml(formatUkDate(todayLocalIso()))}</span></footer>`;
}

const PAGE_CSS = `
    @page { size: A3 landscape; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #1e293b; line-height: 1.35; background: #e2e8f0; }
    /* One A3 sheet: 420 by 297 mm, a hair short so no printer adds a second page. */
    #sheet { width: 420mm; height: 296mm; padding: 10mm; margin: 0 auto; background: #fff; overflow: hidden; font-size: 12pt; display: flex; flex-direction: column; }
    header { display: flex; gap: 6mm; align-items: center; border-bottom: 1.2mm solid #2d2e83; padding-bottom: 3mm; margin-bottom: 4mm; }
    header img { width: 20mm; height: 20mm; object-fit: contain; }
    .grow { flex: 1; min-width: 0; }
    h1 { margin: 0; color: #2d2e83; font-size: 2.1em; line-height: 1.15; }
    .who { margin: 1.5mm 0 0; font-size: 1.05em; } .when { margin: 1mm 0 0; color: #475569; font-size: .95em; }
    .cols { flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr 1.45fr 1fr; gap: 4mm; align-items: start; }
    .panel { border: .3mm solid #94a3b8; border-radius: 1.5mm; padding: 2.5mm 3mm; margin-bottom: 3mm; }
    .hl { background: #eef2ff; border-color: #6366f1; } .aim { font-weight: 700; color: #2d2e83; font-size: 1.1em; }
    h2 { font-size: 1.08em; color: #2d2e83; margin: 0 0 1.5mm; }
    p { margin: 0 0 1.5mm; } p:last-child { margin-bottom: 0; }
    .todo { color: #64748b; font-style: italic; }
    .chart, .fish { display: block; width: 100%; height: auto; margin-bottom: 2mm; }
    table { width: 100%; border-collapse: collapse; font-size: .92em; }
    th, td { border: .25mm solid #cbd5e1; padding: 1.2mm 1.6mm; text-align: left; vertical-align: top; }
    th { background: #eef2ff; color: #312e81; }
    footer { display: flex; justify-content: space-between; color: #475569; font-size: .85em; border-top: .3mm solid #cbd5e1; padding-top: 2mm; margin-top: 2mm; }
    .bar { position: sticky; top: 0; z-index: 2; background: #1e293b; color: #fff; padding: 10px 16px; display: flex; flex-wrap: wrap; gap: 6px 14px; align-items: center; font-size: 15px; }
    .bar button { font: inherit; font-weight: 700; background: #fff; color: #2d2e83; border: 0; border-radius: 6px; padding: 10px 16px; cursor: pointer; }
    @media print { .bar { display: none; } body { background: #fff; } }`;

export async function exportToA3() {
    const data = state.projectData || {};
    // Opened straight away, inside the tap, or the browser blocks it.
    const win = window.open('', '_blank');
    if (!win) {
        if (window.showToast) window.showToast('Please allow pop-ups to open the A3 poster', 'error');
        return;
    }
    win.document.write('<!DOCTYPE html><html lang="en-GB"><head><meta charset="UTF-8"><title>A3 poster</title></head><body style="font-family:Arial,sans-serif;padding:24px">Making your A3 poster…</body></html>');
    win.document.close();

    const main = (Array.isArray(data.measures) && data.measures.find(m => m && (m.chartData || []).length)) || { chartData: data.chartData || [], chartSettings: data.chartSettings };
    const chart = (main.chartData || []).length ? chartImageDataUrl(main) : '';
    const fishbone = causes(data).some(([l]) => !/5 whys/.test(l)) ? await captureFishboneImage() : null;
    const logo = await logoDataUrl();
    if (win.closed) return;

    win.document.open();
    win.document.write(`<!DOCTYPE html>
<html lang="en-GB">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(say(data.meta?.title) || 'QIP')}: A3 poster</title>
    <style>${PAGE_CSS}</style>
</head>
<body>
    <div class="bar"><button type="button" id="print">Print or save as PDF</button><span id="note">Choose A3, landscape. It also reads well printed on A4 with “fit to page”.</span></div>
    <div id="sheet"></div>
</body>
</html>`);
    win.document.close();
    win.document.getElementById('print').addEventListener('click', () => win.print());

    const sheet = win.document.getElementById('sheet');
    const loaded = () => Promise.all([...sheet.querySelectorAll('img')].map(i => (i.complete ? null : new Promise(r => { i.onload = i.onerror = r; setTimeout(r, 4000); }))));
    const cols = () => sheet.querySelector('.cols');
    const fits = () => [...cols().children].every(col => col.scrollHeight <= cols().clientHeight + 1);
    // Fit one page: smaller text first (never under 8 pt), then without the
    // fishbone picture (its causes are then listed in words), then shorter text.
    let shortened = false, done = false;
    // The aim is never shortened. Past 8 cycles only the latest are shown, then
    // fewer if needed, with a line saying how many are in the full report.
    // If nothing fits, the last try is kept and the note says so (F1).
    let left = 0;
    for (const [limit, fish, maxCycles] of [[4000, fishbone, 8], [4000, null, 8], [900, null, 8], [500, null, 6], [300, null, 6], [160, null, 4], [90, null, 4]]) {
        sheet.innerHTML = pageHtml(data, { logo, chart, fishbone: fish, limit, maxCycles });
        await loaded();
        for (let pt = 14; pt >= 8 && !done; pt -= 0.5) { sheet.style.fontSize = pt + 'pt'; done = fits(); }
        left = Math.max(0, ((Array.isArray(data.pdsa) ? data.pdsa : []).filter(Boolean).length) - maxCycles);
        if (done) { shortened = limit < 4000 && / …/.test(sheet.textContent); break; }
    }
    const note = win.document.getElementById('note');
    if (!done) note.textContent = 'This project has too much to fit on one A3 page: some text runs off the bottom. Shorten the longest answers (learning, sustainability, PDSA study) or use the full report.';
    else if (shortened || left) note.textContent = `${shortened ? 'Some long text was shortened to fit one page (look for “…”). ' : ''}${left ? `${left} earlier PDSA cycle${left > 1 ? 's are' : ' is'} left off; the full report has them all. ` : ''}Choose A3, landscape.`;
}
