import { state } from "./state.js";
import { showToast, exportFileName, projectAuthor } from "./utils.js";
import { formatUkDate, todayLocalIso, pdsaDecision, PDSA_DECISION_LABELS } from "./project-metrics.js";
import { fitText, paginateRows } from "./pptx-layout.js";
import { chartImageDataUrl } from "./charts.js";
import { loadExportLib, isExportLibReady } from "./export-libs.js";

// ==========================================================================
// POWERPOINT EXPORT (PptxGenJS)
// ==========================================================================

// "90" and "%" → "90%"; "45" and "minutes" → "45 minutes"; left alone if
// the target already has a unit.
function withUnitText(v, unit) {
    const u = String(unit || '').trim();
    if (!u || !/^[\d.,\s]+$/.test(String(v))) return v;
    return u === '%' ? `${String(v).trim()}%` : `${String(v).trim()} ${u}`;
}

// One export of each kind at a time: a second tap while the first is still
// loading used to download two files (F6).
const exportBusy = {};
export async function exportPPTX() {
    if (exportBusy.pptx) { showToast('The PowerPoint is already being made.', 'info'); return; }
    exportBusy.pptx = true;
    try { await exportPPTXNow(); } finally { exportBusy.pptx = false; }
}
async function exportPPTXNow() {
    // 1. Verify Library Availability
    if (!isExportLibReady('pptx')) showToast('Loading the export tool…', 'info');
    if (!(await loadExportLib('pptx'))) {
        showToast("The export tool could not be loaded. Check your connection and try again.", "error");
        return;
    }

    // 2. Verify Data
    const d = state.projectData;
    if (!d) {
        showToast("No project data to export.", "error");
        return;
    }

    showToast("Generating PowerPoint...", "info");

    // 3. Initialize Presentation
    const pres = new PptxGenJS();
    pres.layout = 'LAYOUT_16x9';
    pres.title = d.meta?.title || 'QIP';
    pres.subject = "Quality improvement project";
    pres.author = projectAuthor(d) || 'QIP Assist';
    pres.company = 'Made with QIP Assist (EM Evidence)';
    
    // --- BRANDING COLORS ---
    const RCEM_PURPLE = "2d2e83";
    const RCEM_LIGHT = "4a4bc4";
    const SLATE_DARK = "0f172a";
    const SLATE_LIGHT = "F8FAFC";
    const BORDER_COLOR = "E2E8F0";

    const LOGO_URL = new URL('./logo.png', window.location.href).href;   // same origin, so previews and offline use work too

    const INK = SLATE_DARK, MUTED = "64748B";
    const cut = { any: false };                     // was any text shortened to fit?
    const say = (v) => String(v ?? '').trim();
    const uk = (v) => (v ? formatUkDate(v) : '');

    // A coloured title bar with the logo clear of the title. Returns the slide.
    const newSlide = (titleText) => {
        const s = pres.addSlide();
        s.addShape(pres.ShapeType.rect, { x: 0, y: 0, w: '100%', h: 0.8, fill: { color: RCEM_PURPLE } });
        const f = fitText(titleText, 8.1, 0.6, 22, 13, true);
        s.addText(f.text, { x: 0.4, y: 0.1, w: 8.1, h: 0.6, fontSize: f.fontSize, bold: true, color: "FFFFFF", valign: 'middle' });
        s.addImage({ path: LOGO_URL, x: 8.95, y: 0.08, w: 0.64, h: 0.64 });
        return s;
    };
    const heading = (s, label, x, y, w, size = 13) => s.addText(label, { x, y, w, h: 0.3, margin: 0, fontSize: size, bold: true, color: RCEM_PURPLE, valign: 'middle' });
    // Text in a tinted box, at the largest size that fits it.
    const textBox = (s, value, box, { fill = SLATE_LIGHT, line = BORDER_COLOR, max = 12, min = 8, color = INK, bold = false, valign = 'top', align = 'left' } = {}) => {
        const f = fitText(value, box.w, box.h, max, min, bold);
        if (f.cut) cut.any = true;
        s.addText(f.text, { ...box, margin: [3.6, 7.2, 3.6, 7.2], fontSize: f.fontSize, bold, color, valign, align, fill: { color: fill }, line: { color: line, width: 0.75 } });
    };
    // A heading above a tinted box.
    const block = (s, label, value, box, opts) => { heading(s, label, box.x, box.y, box.w); textBox(s, value, { ...box, y: box.y + 0.32, h: box.h - 0.32 }, opts); };
    // A table, carried on to a new slide with its own title and header row
    // whenever the next row would not fit.
    const tableSlides = (titleText, headers, rows, colW, fontSize = 9) => {
        const x = 0.5, y = 1.0, room = 5.35 - y - 0.32;
        const pages = paginateRows(rows, colW, fontSize, room);
        if (pages.cut) cut.any = true;
        pages.forEach((pg, i) => {
            const s = newSlide(pages.length > 1 ? `${titleText} (${i + 1} of ${pages.length})` : titleText);
            const head = headers.map(h => ({ text: h, options: { bold: true, color: "FFFFFF", fill: { color: RCEM_PURPLE } } }));
            s.addTable([head, ...pg.rows.map(r => r.map(text => ({ text, options: { color: INK } })))], {
                x, y, w: colW.reduce((a, b) => a + b, 0), colW, rowH: [0.32, ...pg.heights],
                fontSize, border: { type: 'solid', pt: 1, color: BORDER_COLOR }, valign: 'top', margin: [0.05, 0.08, 0.05, 0.08]
            });
        });
    };

    const c = d.checklist || {};
    const cycles = Array.isArray(d.pdsa) ? d.pdsa.filter(Boolean) : [];
    const cycleName = (p, i) => (/^\s*(pdsa|cycle)\s*\d/i.test(p.title || '') ? say(p.title) : `Cycle ${i + 1}: ${say(p.title) || 'Untitled'}`);

    // =======================================
    // TITLE SLIDE
    // =======================================
    let slide = pres.addSlide();
    slide.background = { color: "FFFFFF" };
    slide.addShape(pres.ShapeType.rect, { x: 0, y: 0, w: '100%', h: 0.35, fill: { color: RCEM_PURPLE } });
    slide.addImage({ path: LOGO_URL, x: 0.8, y: 0.7, w: 1.1, h: 1.1 });
    const mainTitle = fitText(say(d.meta?.title) || "Quality Improvement Project", 8.4, 1.5, 34, 18, true);
    slide.addText(mainTitle.text, { x: 0.8, y: 1.95, w: 8.4, h: 1.5, margin: 0, fontSize: mainTitle.fontSize, bold: true, color: RCEM_PURPLE, valign: 'middle' });
    const team = (d.teamMembers || []).filter(m => m && m.name);
    if (!team.length && projectAuthor(d)) {
        slide.addText(projectAuthor(d), { x: 0.8, y: 3.55, w: 8.4, h: 0.5, margin: 0, fontSize: 14, color: RCEM_LIGHT, valign: 'top' });
    }
    if (team.length) {
        const names = fitText(team.map(m => (m.role ? `${m.name} (${m.role})` : m.name)).join(', '), 8.4, 0.95, 14, 9);
        slide.addText(names.text, { x: 0.8, y: 3.55, w: 8.4, h: 0.95, margin: 0, fontSize: names.fontSize, color: RCEM_LIGHT, valign: 'top' });
    }
    slide.addText(`Quality improvement project | ${uk(todayLocalIso())} | Made with QIP Assist by EM Evidence`, { x: 0.8, y: 4.75, w: 8.4, h: 0.3, margin: 0, fontSize: 12, color: MUTED });

    // =======================================
    // BACKGROUND, THEN AIM AND MEASURES
    // =======================================
    slide = newSlide("Background");
    const back = [
        ['The problem', say(c.problem_desc) || 'No problem statement yet.', { fill: SLATE_LIGHT }],
        ['Department and setting', say(c.problem_context), { fill: "F0FDF4", line: "BBF7D0" }],
        ['Baseline evidence', say(c.problem_evidence), { fill: "FFFBEB", line: "FDE68A" }]
    ].filter(b => b[1]);
    // Boxes share the height in proportion to how much each has to say.
    const weight = back.map(b => Math.max(140, Math.min(900, b[1].length)));
    const total = weight.reduce((a, b) => a + b, 0), room = 4.35 - 0.12 * (back.length - 1);
    let by = 0.95;
    back.forEach(([label, value, opts], i) => {
        const h = Math.max(1.0, (room - back.length) * (weight[i] / total) + 1.0);
        block(slide, label, value, { x: 0.5, y: by, w: 9, h }, { max: 14, ...opts });
        by += h + 0.12;
    });

    slide = newSlide("Aim and measures");
    block(slide, "Aim", say(c.aim) || "No aim yet.", { x: 0.5, y: 0.95, w: 9, h: 1.35 }, { max: 16, bold: true, color: RCEM_PURPLE, fill: "EEF2FF", line: "C7D2FE", valign: 'middle' });
    let my = 2.42;
    if (say(c.aim_target)) { textBox(slide, `Target: ${withUnitText(say(c.aim_target), ((Array.isArray(d.measures) && d.measures[0]) || {}).unit)}`, { x: 0.5, y: my, w: 9, h: 0.34 }, { fill: "DCFCE7", line: "86EFAC", color: "166534", bold: true, valign: 'middle' }); my += 0.46; }
    if (say(c.aim2)) { block(slide, "Second aim", say(c.aim2), { x: 0.5, y: my, w: 9, h: 0.95 }, { fill: "EEF2FF", line: "C7D2FE" }); my += 1.05; }
    [['Outcome measure', c.outcome_measure], ['Process measure', c.process_measure], ['Balancing measure', c.balance_measure]]
        .forEach(([label, value], i) => block(slide, label, say(value) || 'Not set yet', { x: 0.5 + i * 3.05, y: my, w: 2.9, h: 5.35 - my }, {}));

    // =======================================
    // DRIVER DIAGRAM
    // =======================================
    const drivers = d.drivers || {};
    const columns = [
        ['Primary drivers', drivers.primary, "EFF6FF", "BFDBFE"],
        ['Secondary drivers', drivers.secondary, "F0F9FF", "BAE6FD"],
        ['Change ideas', drivers.changes, "ECFDF5", "A7F3D0"]
    ].map(([label, list, fill, line]) => ({ label, fill, line, list: (Array.isArray(list) ? list : []).map(x => say(typeof x === 'string' ? x : x?.text)).filter(Boolean) }));
    if (columns.some(col => col.list.length)) {
        slide = newSlide("Why it happens: driver diagram");
        columns.forEach((col, i) => {
            const x = 0.5 + i * 3.05, n = col.list.length;
            heading(slide, col.label, x, 0.95, 2.9);
            if (!n) return;
            const step = Math.min(0.85, 4.05 / n);          // every item is shown, however many there are
            col.list.forEach((t, k) => textBox(slide, t, { x, y: 1.3 + k * step, w: 2.9, h: step - Math.min(0.1, step * 0.15) }, { fill: col.fill, line: col.line, max: 12, min: 7, valign: 'middle' }));
        });
    }

    // =======================================
    // SWOT AND PEST (only if filled in)
    // =======================================
    const quads = (titleText, items) => {
        if (!items.some(q => say(q[1]))) return;
        slide = newSlide(titleText);
        items.forEach(([label, value, fill, line], i) => block(slide, label, say(value) || 'Not filled in', { x: 0.5 + (i % 2) * 4.6, y: 0.95 + Math.floor(i / 2) * 2.25, w: 4.4, h: 2.12 }, { fill, line }));
    };
    const swot = c.swot || {}, pest = c.pest || {};
    quads("SWOT analysis", [["Strengths", swot.strengths, "ECFDF5", "A7F3D0"], ["Weaknesses", swot.weaknesses, "FEF2F2", "FECACA"], ["Opportunities", swot.opportunities, "EFF6FF", "BFDBFE"], ["Threats", swot.threats, "FFFBEB", "FDE68A"]]);
    quads("PEST analysis", [["Political", pest.political, "F5F3FF", "DDD6FE"], ["Economic", pest.economic, "F0FDFA", "99F6E4"], ["Social", pest.social, "FDF2F8", "FBCFE8"], ["Technological", pest.technological, "ECFEFF", "A5F3FC"]]);

    // =======================================
    // RISKS AND TIMELINE
    // =======================================
    const fmea = Array.isArray(d.fmea) ? d.fmea.filter(Boolean) : [];
    if (fmea.length) {
        tableSlides("Risks (FMEA; RPN = likelihood × severity × detectability)", ["Process step", "What could go wrong", "RPN", "What we will do"],
            fmea.map(row => [say(row.step), say(row.failureMode), String((parseInt(row.likelihood) || 1) * (parseInt(row.severity) || 1) * (parseInt(row.detectability) || 1)), say(row.mitigation)]),
            [2.1, 2.6, 0.7, 3.6]);
    }
    const tasks = (Array.isArray(d.gantt) ? d.gantt : []).filter(t => t && (t.name || t.start));
    if (tasks.length) {
        const TYPES = { plan: 'Planning', pdsa: 'PDSA / Do', do: 'PDSA / Do', study: 'Study', act: 'Act / Sustain', sustain: 'Act / Sustain', data: 'Data collection' };
        tableSlides("Project timeline", ["Task", "Start", "End", "Type"],
            [...tasks].sort((a, b) => String(a.start || '').localeCompare(String(b.start || ''))).map(t => [say(t.name) || 'Untitled', uk(t.start), uk(t.end), t.milestone ? 'Milestone' : (TYPES[t.type] || say(t.type))]),
            [4.6, 1.5, 1.5, 1.4], 10);
    }

    // =======================================
    // PDSA CYCLES
    // =======================================
    if (cycles.length) {
        tableSlides('PDSA cycles', ["Cycle", "Plan and prediction", "Study", "Act"],
            cycles.map((p, i) => [
                [cycleName(p, i), uk(p.startDate || p.start)].filter(Boolean).join('\n'),
                [say(p.plan || p.desc) || 'No plan yet', say(p.prediction) && `Prediction: ${say(p.prediction)}`].filter(Boolean).join('\n'),
                say(p.study) || 'Not written yet',
                [PDSA_DECISION_LABELS[pdsaDecision(p)], say(p.act)].filter(Boolean).join('\n') || 'Not decided yet'
            ]), [1.7, 2.9, 2.4, 2.0], 9);
    }
    // Only cycles the team decided to adopt: a finished cycle may have been abandoned.
    const adopted = cycles.map((p, i) => ({ p, i })).filter(x => pdsaDecision(x.p) === 'adopted');
    if (adopted.length) {
        tableSlides("Changes we adopted", ["Change", "What happens now"], adopted.map(({ p, i }) => [cycleName(p, i), say(p.act) || 'Adopted']), [3.2, 5.8], 11);
    }

    // =======================================
    // RESULTS: one slide for each measure with data
    // =======================================
    const measures = (Array.isArray(d.measures) && d.measures.length ? d.measures : [{ name: '', chartData: d.chartData, chartSettings: d.chartSettings }])
        .filter(m => m && Array.isArray(m.chartData) && m.chartData.length);
    const analysis = say(c.results_analysis || c.results_text);
    measures.forEach((m, i) => {
        slide = newSlide(m.name ? `Results: ${m.name}` : 'Results');
        const url = chartImageDataUrl(m);
        const h = i === 0 && analysis ? 3.0 : 4.4, w = h * (1200 / 675);
        if (url) slide.addImage({ data: url, x: (10 - w) / 2, y: 0.9, w, h, altText: `Chart of ${m.name || 'the measure'}, ${m.chartData.length} data points` });
        else textBox(slide, "No chart could be drawn for this measure. Open it on the Data page to see why.", { x: 0.5, y: 1.2, w: 9, h: 0.6 }, {});
        if (i === 0 && analysis) textBox(slide, analysis, { x: 0.5, y: 3.98, w: 9, h: 1.4 }, { max: 13 });
    });
    if (!measures.length) {
        slide = newSlide('Results');
        textBox(slide, analysis || "No data yet.", { x: 0.5, y: 1.0, w: 9, h: 4.3 }, { max: 14 });
    }

    // =======================================
    // SURVEYS, SUSTAINABILITY, ABSTRACT, REFERENCES
    // =======================================
    if (Array.isArray(d.surveys) && d.surveys.length) {
        tableSlides("Surveys and feedback", ["Survey", "Responses", "What it showed"],
            d.surveys.map(s => [say(s.title) || 'Untitled survey', String(Array.isArray(s.responses) ? s.responses.length : 0), say(s.summary) || 'No summary yet']), [2.6, 1.0, 5.4], 11);
    }
    slide = newSlide("Sustainability and learning");
    block(slide, "Keeping the change going", say(c.sustainability) || "No sustainability plan yet.", { x: 0.5, y: 0.95, w: 4.4, h: 4.4 }, { max: 13 });
    block(slide, "What we learnt", say(c.learning_points) || "No learning points yet.", { x: 5.1, y: 0.95, w: 4.4, h: 4.4 }, { max: 13, fill: "EEF2FF", line: "C7D2FE" });

    const abs = (k) => say(c[k] || d[k]);
    quads("Abstract", [["Background", abs('abstract_background'), "EFF6FF", "BFDBFE"], ["Methods", abs('abstract_methods'), "F0FDF4", "BBF7D0"], ["Results", abs('abstract_results'), "FFFBEB", "FDE68A"], ["Conclusions", abs('abstract_conclusions'), "EEF2FF", "C7D2FE"]]);

    // Same two places the app itself keeps references.
    const refs = (Array.isArray(c.referencesList) && c.referencesList.length ? c.referencesList : (d.referencesList || [])).filter(Boolean);
    const refText = refs.map((r, i) => `${i + 1}. ${[say(r.authors), r.year && (/[()]/.test(say(r.year)) ? say(r.year) : `(${say(r.year)})`), say(r.title)].filter(Boolean).join(' ')}${r.keyFinding ? `. ${say(r.keyFinding)}` : ''}`).join('\n');
    if (refText || say(c.lit_review)) {
        slide = newSlide(refText ? "References" : "Evidence");
        textBox(slide, refText || say(c.lit_review), { x: 0.5, y: 1.0, w: 9, h: 4.35 }, { max: 13, min: 8 });
    }
    const hra = c.hraChecklist || {};
    const hraDone = [hra.q1, hra.q2, hra.q3, hra.q4].every(v => v);
    if (say(c.ethics) || hraDone || say(c.operational_definition)) {
        slide = newSlide("Governance and definitions");
        const parts = [
            ['Ethics and governance', [hraDone ? (hra.q1 === 'yes' || hra.q2 === 'yes' ? 'Research checklist: likely to need formal ethics approval.' : 'Research checklist: service evaluation or QI, so no formal ethics approval needed.') : '', say(c.ethics)].filter(Boolean).join('\n')],
            ['How the measure is defined', say(c.operational_definition)]
        ].filter(p => p[1]);
        const w = parts.length === 2 ? 4.4 : 9;
        parts.forEach(([label, value], i) => block(slide, label, value, { x: 0.5 + i * 4.6, y: 0.95, w, h: 4.4 }, { max: 13 }));
    }

    // 4. Save File
    try {
        await pres.writeFile({ fileName: `${exportFileName(d.meta?.title, 'slides')}.pptx` });
    } catch (e) {
        console.error('[PowerPoint]', e);
        showToast("The PowerPoint could not be made. Please try again.", "error");
        return;
    }
    showToast(cut.any ? "PowerPoint saved. Some long text was shortened to fit: look for “…”. The full text is in the report PDF." : "PowerPoint saved", "success");
}

// ==========================================================================
// PRINT POSTER (Browser Print Helper)
// ==========================================================================

export function printPoster() {
    printPosterOnly();
}

// The report PDF is a picture of the Whole Project View, so it is laid out
// at the printed width first (A4 portrait, 10 mm side margins) and page
// breaks are then placed between blocks — or between the lines of a long
// paragraph — so nothing is sliced through or pushed onto a near-blank page.
const PDF_MARGIN_MM = [18, 16, 18, 16];           // top, left, bottom, right
const PDF_INNER_W_MM = 210 - PDF_MARGIN_MM[1] - PDF_MARGIN_MM[3];
const PDF_INNER_H_MM = 297 - PDF_MARGIN_MM[0] - PDF_MARGIN_MM[2];
const PDF_SCALE = 2;

const PDF_SCREEN_W = 1280;

// The report is laid out by the same style rules as the screen, so on a phone
// it came out in the phone's one-column layout (two pages longer). While the
// PDF is made, every width rule answers as it would on a laptop.
// Returns a function that puts the rules back.
function useLaptopLayout(doc = document) {
    const changed = [];
    const answer = (text) => text.split(',').some(q => {
        const min = [...q.matchAll(/min-width:\s*([\d.]+)(px|r?em)/g)].every(m => PDF_SCREEN_W >= m[1] * (m[2] === 'px' ? 1 : 16));
        const max = [...q.matchAll(/max-width:\s*([\d.]+)(px|r?em)/g)].every(m => PDF_SCREEN_W <= m[1] * (m[2] === 'px' ? 1 : 16));
        return /(min|max)-width/.test(q) && min && max;
    });
    const walk = (rules) => [...rules].forEach(rule => {
        const text = rule.media && rule.cssRules ? rule.media.mediaText : '';
        if (/(min|max)-width/.test(text) && !/print/.test(text)) {
            changed.push([rule, text]);
            rule.media.mediaText = answer(text) ? 'all' : 'not all';
        }
    });
    [...doc.styleSheets].forEach(sheet => { try { walk(sheet.cssRules); } catch (e) { /* another site's style sheet */ } });
    return () => changed.forEach(([rule, text]) => { rule.media.mediaText = text; });
}

// Covers the page while its layout is borrowed for the PDF.
function busyCover(text) {
    const el = document.createElement('div');
    el.setAttribute('role', 'status');
    el.style.cssText = 'position:fixed;inset:0;z-index:100000;background:#f8fafc;color:#1e293b;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;font:600 18px/1.4 Inter,Arial,sans-serif;';
    el.textContent = text;
    document.body.appendChild(el);
    return () => el.remove();
}

const wait = (ms) => new Promise(r => setTimeout(r, ms));

// Charts are redrawn at the printed width (and at a higher pixel density so
// they stay sharp), captured as images, then put back as they were.
function captureCharts(source) {
    const images = [];
    source.querySelectorAll('canvas').forEach(cv => {
        const chart = window.Chart && window.Chart.getChart ? window.Chart.getChart(cv) : null;
        let url = '';
        try {
            if (chart) {
                chart.stop();
                chart.options.devicePixelRatio = 3;
                chart.resize();
                chart.update('none');
            }
            url = cv.toDataURL('image/png');
        } catch (e) { console.warn('[pdf] chart capture failed', e); }
        images.push(url);
    });
    return images;
}

function restoreCharts(source) {
    source.querySelectorAll('canvas').forEach(cv => {
        const chart = window.Chart && window.Chart.getChart ? window.Chart.getChart(cv) : null;
        if (!chart) return;
        try { delete chart.options.devicePixelRatio; chart.resize(); chart.update('none'); } catch (e) { /* leave as is */ }
    });
}

function buildPdfClone(source, chartImages) {
    const holder = document.createElement('div');
    holder.style.cssText = 'position:absolute;left:-12000px;top:0;';
    const root = document.createElement('div');
    root.className = 'pdf-export';
    root.style.width = PDF_INNER_W_MM + 'mm';
    root.style.background = '#ffffff';
    const clone = source.cloneNode(true);
    clone.querySelectorAll('canvas').forEach((cv, i) => {
        const img = document.createElement('img');
        img.src = chartImages[i] || '';
        img.alt = '';
        img.style.cssText = 'display:block;width:100%;height:auto;';
        if (cv.parentElement) cv.parentElement.style.height = 'auto';
        cv.replaceWith(img);
    });
    // Collapsed "show more" panels print open, without their toggle.
    clone.querySelectorAll('details').forEach(det => {
        const div = document.createElement('div');
        [...det.childNodes].forEach(n => { if (n.nodeName !== 'SUMMARY') div.appendChild(n); });
        det.replaceWith(div);
    });
    clone.querySelectorAll('button, .no-print').forEach(el => el.remove());
    clone.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    clone.removeAttribute('id');
    root.appendChild(clone);
    holder.appendChild(root);
    document.body.appendChild(holder);
    return { holder, root };
}

const PDF_OPTIONS = {
    margin: PDF_MARGIN_MM,
    image: { type: 'jpeg', quality: 0.92 },
    html2canvas: { scale: PDF_SCALE, onclone: (doc) => { useLaptopLayout(doc); }, useCORS: true, logging: false, allowTaint: true, backgroundColor: '#ffffff' },
    jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
    pagebreak: { mode: ['legacy'] }
};

// The page height, in CSS pixels, that html2pdf will slice the report at:
// floor(canvas width × page ratio) canvas pixels. The canvas width is
// rounded by html2canvas, so it is measured with a tiny probe of the same
// width rather than worked out.
async function pdfPageHeightPx(root) {
    try {
        const probe = document.createElement('div');
        probe.style.cssText = `width:${PDF_INNER_W_MM}mm;height:4px;background:#fff`;
        const worker = html2pdf().set(PDF_OPTIONS).from(probe);
        await worker.toCanvas();
        const canvas = worker.prop.canvas, ratio = worker.prop.pageSize.inner.ratio;
        if (canvas && canvas.width && ratio) return Math.floor(canvas.width * ratio) / PDF_SCALE;
    } catch (e) { console.warn('[pdf] page probe failed', e); }
    const w = Math.ceil(root.getBoundingClientRect().width);
    return Math.floor(w * PDF_SCALE * (PDF_INNER_H_MM / PDF_INNER_W_MM)) / PDF_SCALE;
}

function paginateForPdf(root, pageH) {
    const PAD = 6;                        // breathing room at the top of a new page
    const originTop = () => root.getBoundingClientRect().top;
    const box = (el) => { const r = el.getBoundingClientRect(); const t = originTop(); return { top: r.top - t, bottom: r.bottom - t, h: r.height }; };
    const pageEndFor = (y) => (Math.floor((y + 0.5) / pageH) + 1) * pageH;
    const isHeading = (el) => /^H[1-6]$/.test(el.tagName);
    const atomicTags = new Set(['IMG', 'svg', 'SVG', 'TR', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TABLE', 'THEAD']);

    const makeSpacer = (el, h) => {
        if (el.tagName === 'TR') {
            const tr = document.createElement('tr');
            tr.className = 'pdf-spacer';
            // Exactly as many columns as the table has: more would squash a
            // fixed-width table such as the RACI chart.
            const cols = Math.max(1, ...[...el.closest('table').rows].map(row => [...row.cells].reduce((n, c) => n + c.colSpan, 0)));
            tr.innerHTML = `<td colspan="${cols}" style="height:${h}px;padding:0;border:0;background:#fff"></td>`;
            return tr;
        }
        const d = document.createElement('div');
        d.className = 'pdf-spacer';
        d.style.cssText = `height:${h}px;margin:0;padding:0;`;
        const parent = el.parentElement;
        const ps = parent ? getComputedStyle(parent) : null;
        if (ps && ps.display.includes('grid')) d.style.gridColumn = '1 / -1';
        else if (ps && ps.display.includes('flex') && ps.flexWrap === 'wrap') d.style.cssText += 'flex:0 0 100%;width:100%;';
        return d;
    };
    const setSpacerHeight = (sp, h) => {
        const target = sp.tagName === 'TR' ? sp.firstElementChild : sp;
        target.style.height = Math.max(0, h) + 'px';
    };
    // Push `el` to the top of the next page, correcting for margins/gaps.
    // A short title block (a heading, a small header bar holding one, or a
    // one-line bold label) directly above the element moves with it.
    const isTitle = (el, b) => isHeading(el) || !!el.querySelector('h1,h2,h3,h4,h5,h6') || (b.h <= 40 && /\bfont-(bold|semibold)\b/.test(el.className || ''));
    const titleAbove = (el, pageEnd) => {
        const prev = el.previousElementSibling;
        if (!prev || prev.classList.contains('pdf-spacer')) return null;
        const b = box(prev);
        if (b.h > 90 || pageEndFor(b.top) !== pageEnd) return null;
        return isTitle(prev, b) ? prev : null;
    };
    const withTitles = (el, pageEnd) => {
        for (let k = 0; k < 8; k++) {
            const t = titleAbove(el, pageEnd);
            if (t) { el = t; continue; }
            const parent = el.parentElement;
            // First row of a table body: keep the table's header row with it.
            if (el.tagName === 'TR' && !el.previousElementSibling && parent && parent.tagName === 'TBODY') {
                const table = el.closest('table');
                if (table && pageEndFor(box(table).top) === pageEnd) { el = table; continue; }
            }
            // First thing in its box: the box (and any title above it) moves instead.
            if (!el.previousElementSibling && parent && parent !== root && !/^(TABLE|THEAD|TBODY|TFOOT|TR)$/.test(parent.tagName) && pageEndFor(box(parent).top) === pageEnd) { el = parent; continue; }
            break;
        }
        return el;
    };
    const pushToNextPage = (el, pageEnd) => {
        el = withTitles(el, pageEnd);
        const want = pageEnd + PAD;
        const sp = makeSpacer(el, Math.max(0, want - box(el).top));
        el.parentNode.insertBefore(sp, el);
        for (let k = 0; k < 2; k++) {
            const diff = want - box(el).top;
            if (Math.abs(diff) < 0.5) break;
            const cur = parseFloat((sp.tagName === 'TR' ? sp.firstElementChild : sp).style.height) || 0;
            setSpacerHeight(sp, cur + diff);
        }
    };

    const isInlineOnly = (el) => [...el.children].every(ch => ch.tagName === 'BR' || /^inline/.test(getComputedStyle(ch).display));

    // Line boxes of the text itself (not of inline elements, which can span lines).
    const lineRects = (el) => {
        const t0 = originTop();
        const out = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
            if (!node.length || !node.textContent.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            [...range.getClientRects()].forEach(r => { if (r.height > 1 && r.height < 60) out.push({ top: r.top - t0, bottom: r.bottom - t0 }); });
        }
        return out.sort((x, y) => x.top - y.top);
    };
    const charTop = (node, i) => {
        for (let j = i; j < Math.min(node.length, i + 40); j++) {
            const r = document.createRange();
            r.setStart(node, j); r.setEnd(node, j + 1);
            const rect = r.getBoundingClientRect();
            if (rect.height > 0) return rect.top - originTop();
        }
        return null;
    };
    // Insert a line break spacer before the first character on the line
    // starting at `lineTop`, sized so that line opens the next page.
    const splitAtLine = (el, lineTop, pageEnd) => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
            if (!node.length) continue;
            const last = charTop(node, Math.max(0, node.length - 1)) ?? charTop(node, 0);
            if (last === null || last < lineTop - 1) continue;
            let lo = 0, hi = node.length - 1;
            while (lo < hi) {
                const mid = (lo + hi) >> 1;
                const tm = charTop(node, mid);
                if (tm === null || tm >= lineTop - 1) hi = mid; else lo = mid + 1;
            }
            const rest = lo > 0 ? node.splitText(lo) : node;
            const sp = document.createElement('span');
            sp.className = 'pdf-spacer';
            sp.style.cssText = 'display:block;height:0;';
            rest.parentNode.insertBefore(sp, rest);
            const want = pageEnd + PAD;
            for (let k = 0; k < 3; k++) {
                const now = charTop(rest, 0);
                if (now === null) break;
                const diff = want - now;
                if (Math.abs(diff) < 0.5) break;
                sp.style.height = Math.max(0, (parseFloat(sp.style.height) || 0) + diff) + 'px';
            }
            return true;
        }
        return false;
    };
    // Long text: break between lines at every page boundary it crosses.
    const splitLongText = (el) => {
        let lastTop = -Infinity;
        for (let k = 0; k < 60; k++) {
            const cross = lineRects(el).find(l => l.top > lastTop + 1 && l.bottom > pageEndFor(l.top) + 0.5);
            if (!cross) return;
            const pe = pageEndFor(cross.top);
            if (!splitAtLine(el, cross.top, pe)) return;
            lastTop = pe;          // that line now opens the next page
        }
    };

    // A table breaks between its rows, and its header row is repeated on the
    // next page. Returns false (so the whole table moves instead) when the
    // page has no room for the header and a few rows.
    const splitTable = (table) => {
        const rows = [...table.tBodies].flatMap(b => [...b.rows]).filter(row => row.offsetHeight > 0);
        const start = rows[Math.min(3, rows.length - 1)];
        if (rows.length < 5 || box(start).bottom > pageEndFor(box(table).top) + 0.5) return false;
        // A row with a single cell across the table is a group title.
        const isGroupTitle = (row) => row.cells.length === 1 && row.cells[0].colSpan > 1;
        for (let i = 1; i < rows.length; i++) {
            const b = box(rows[i]);
            const pageEnd = pageEndFor(b.top);
            if (b.bottom <= pageEnd + 0.5) continue;
            if (b.h > pageH * 0.5) { visit(rows[i]); continue; }
            const onThisPage = (k) => pageEndFor(box(rows[k]).top) === pageEnd;
            let at = i;
            // Never leave the last row alone on the next page, nor a group
            // title alone at the foot of this one.
            if (at === rows.length - 1 && !isGroupTitle(rows[at - 1]) && onThisPage(at - 1)) at--;
            if (isGroupTitle(rows[at - 1]) && onThisPage(at - 1)) at--;
            const first = rows[at];
            const head = table.tHead ? [...table.tHead.rows].map(row => row.cloneNode(true)) : [];
            head.forEach(row => { row.className += ' pdf-repeated-head'; first.parentNode.insertBefore(row, first); });
            const top = head[0] || first;
            const sp = makeSpacer(top, 0);
            top.parentNode.insertBefore(sp, top);
            setSpacerHeight(sp, pageEnd + PAD - box(top).top);
        }
        return true;
    };

    const visible = (el) => { const r = el.getBoundingClientRect(); return r.height > 0 || r.width > 0; };

    const visit = (el, depth = 0) => {
        if (depth > 40 || el.classList?.contains('pdf-spacer')) return;
        let r = box(el);
        if (r.h <= 0) return;
        const pageEnd = pageEndFor(r.top);
        // A heading never sits alone at the foot of a page.
        if (isHeading(el) && r.bottom <= pageEnd && pageEnd - r.bottom < 70) { pushToNextPage(el, pageEnd); return; }
        if (r.bottom <= pageEnd + 0.5) return;
        const display = getComputedStyle(el).display;
        const isGrid = display.includes('grid');
        const isFlexRow = display.includes('flex') && !getComputedStyle(el).flexDirection.startsWith('column');
        const small = r.h <= pageH * 0.3;
        if (el.tagName === 'TABLE' && !small && splitTable(el)) return;
        // The timeline keeps its month headings, unless it is most of a page tall.
        if (el.hasAttribute('data-pdf-keep') && r.h <= pageH * 0.6) { pushToNextPage(el, pageEnd); return; }
        if (atomicTags.has(el.tagName) ? r.h <= pageH : small) { pushToNextPage(el, pageEnd); return; }
        const isWrapRow = isFlexRow && getComputedStyle(el).flexWrap === 'wrap';
        if (((isFlexRow && !isWrapRow) || (isGrid && el.children.length <= 1)) && r.h <= pageH) { pushToNextPage(el, pageEnd); return; }
        if (isGrid || isWrapRow) {
            // Break between grid rows with a full-width spacer.
            const items = [...el.children].filter(ch => !ch.classList.contains('pdf-spacer') && visible(ch));
            for (let i = 0; i < items.length; i++) {
                const rowTop = box(items[i]).top;
                const row = items.filter(it => Math.abs(box(it).top - rowTop) < 2);
                if (row[0] !== items[i]) continue;
                const rowBottom = Math.max(...row.map(it => box(it).bottom));
                const end = pageEndFor(rowTop);
                if (rowBottom > end + 0.5) {
                    const rowH = rowBottom - rowTop;
                    if (rowH <= pageH * 0.3 || (row.length > 1 && rowH <= pageH)) pushToNextPage(items[i], end);
                    else row.forEach(it => visit(it, depth + 1));
                }
            }
            return;
        }
        if (!el.children.length || isInlineOnly(el)) { splitLongText(el); return; }
        [...el.children].forEach(ch => visit(ch, depth + 1));
    };

    [...root.children].forEach(ch => visit(ch));
}

// Running header (from page 2) and "Page n of N" footer, drawn in the margins.
// jsPDF's built-in font only covers Latin-1, so other characters are simplified.
function addPageFurniture(pdf, title) {
    const plain = (t) => String(t || '').replace(/[\u2013\u2014]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[^\x20-\xff]/g, '');
    const short = (t, n) => (t.length > n ? t.slice(0, n - 1) + '...' : t);
    const pages = pdf.internal.getNumberOfPages();
    const w = pdf.internal.pageSize.getWidth();
    const h = pdf.internal.pageSize.getHeight();
    const [top, left, bottom, right] = PDF_MARGIN_MM;
    const head = short(plain(title), 95);
    for (let i = 1; i <= pages; i++) {
        pdf.setPage(i);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8);
        pdf.setTextColor(100, 116, 139);
        if (i > 1) {
            pdf.text(head, left, top - 8);
            pdf.setDrawColor(226, 232, 240);
            pdf.setLineWidth(0.2);
            pdf.line(left, top - 6, w - right, top - 6);
        }
        pdf.text('QIP report - generated by QIP Assist (EM Evidence)', left, h - bottom + 10);
        pdf.text(`Page ${i} of ${pages}`, w - right, h - bottom + 10, { align: 'right' });
    }
}

export function printPosterOnly() {
    const { state } = window._qipModules || {};
    if (!state?.projectData) { showToast("No project loaded.", "error"); return; }

    const fullView = document.getElementById('view-full');
    if (!fullView) { showToast("Error locating report.", "error"); return; }

    const wasHidden = fullView.classList.contains('hidden');
    let prevView = null;
    if (wasHidden) {
        const active = document.querySelector('.view-section:not(.hidden)');
        if (active) prevView = active.id.replace('view-', '');
        if (window.router) window.router('full');
    }
    const goBack = () => { if (prevView && window.router) window.router(prevView); };

    setTimeout(async () => {
        const exportTarget = document.getElementById('full-project-container');
        if (!exportTarget) { showToast("Could not locate report content.", "error"); return; }
        if (exportBusy.pdf) { showToast('The report PDF is already being made.', 'info'); return; }
        exportBusy.pdf = true;
        if (!isExportLibReady('html2pdf')) showToast('Loading the export tool…', 'info');
        if (!(await loadExportLib('html2pdf'))) { exportBusy.pdf = false; showToast("The export tool could not be loaded. Check your connection and try again.", "error"); goBack(); return; }

        const title = state?.projectData?.meta?.title || 'QIP Report';
        const filename = `${exportFileName(title, 'report')}.pdf`;

        let holder = null;
        const uncover = busyCover('Making your report PDF. This can take up to a minute…');
        const restoreLayout = useLaptopLayout();
        const prevWidth = exportTarget.style.width;
        try {
            exportTarget.style.width = PDF_INNER_W_MM + 'mm';
            await wait(50);
            const chartImages = captureCharts(exportTarget);
            exportTarget.style.width = prevWidth;
            restoreCharts(exportTarget);

            const built = buildPdfClone(exportTarget, chartImages);
            holder = built.holder;
            await Promise.all([...built.root.querySelectorAll('img')].map(img => img.decode ? img.decode().catch(() => {}) : null));
            if (document.fonts && document.fonts.ready) await document.fonts.ready;
            // html2canvas draws an inline SVG at its width/height attributes,
            // so give each one its laid-out size (a "100%" width otherwise
            // renders zoomed in and cropped).
            built.root.querySelectorAll('svg').forEach(svg => {
                const r = svg.getBoundingClientRect();
                if (r.width && r.height) { svg.setAttribute('width', r.width); svg.setAttribute('height', r.height); }
            });
            const pageH = await pdfPageHeightPx(built.root);
            paginateForPdf(built.root, pageH);

            await html2pdf().set({ ...PDF_OPTIONS, filename }).from(built.root).toPdf().get('pdf')
                .then(pdf => { addPageFurniture(pdf, title); try { pdf.setProperties({ title, subject: 'Quality improvement project report', creator: 'QIP Assist (EM Evidence)', author: projectAuthor(state.projectData) || '' }); } catch (e) { /* older jsPDF */ } return pdf; }).save();
            showToast(`PDF saved: ${filename}`, "success");
        } catch (err) {
            console.error("PDF error:", err);
            showToast("PDF generation failed. Try using browser print (Ctrl+P) instead.", "error");
        } finally {
            exportTarget.style.width = prevWidth;
            if (holder) holder.remove();
            restoreLayout();
            uncover();
            exportBusy.pdf = false;
            goBack();
        }
    }, wasHidden ? 900 : 200);
}
