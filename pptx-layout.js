// pptx-layout.js — sizes text to fit its box on a slide.
//
// PowerPoint only shrinks text once someone edits the box, so the size is
// worked out here from the length of the text. All sizes are in inches and
// points; the estimate is deliberately a little generous.

const CHAR_WIDTH = 0.5;     // average character width, as a share of the font size (Arial/Calibri)
const LINE_HEIGHT = 1.22;

export function estimateLines(text, widthIn, pt, bold = false) {
    const perLine = Math.max(4, Math.floor((widthIn * 72) / (pt * CHAR_WIDTH * (bold ? 1.08 : 1))));
    return String(text || '').split('\n').reduce((lines, para) => {
        // Wrap word by word, as PowerPoint does.
        let used = 0, n = 1;
        para.split(/\s+/).filter(Boolean).forEach(w => {
            const len = w.length;
            if (used && used + 1 + len > perLine) { n++; used = 0; }
            if (len > perLine) { n += Math.floor(len / perLine); used = len % perLine; }
            else used += (used ? 1 : 0) + len;
        });
        return lines + n;
    }, 0);
}

export function textHeight(text, widthIn, pt, bold = false) {
    return (estimateLines(text, widthIn, pt, bold) * pt * LINE_HEIGHT) / 72;
}

// Cuts at the end of a sentence where one falls late enough, otherwise at the
// end of a word. Never mid-word. Text that fits comes back unchanged.
export function cutAtWord(text, max) {
    const t = String(text || '').trim();
    if (t.length <= max) return t;
    const head = t.slice(0, max);
    const sentence = Math.max(head.lastIndexOf('. '), head.lastIndexOf('? '), head.lastIndexOf('! '), head.lastIndexOf('.\n'));
    if (sentence > max * 0.6) return `${head.slice(0, sentence + 1)} …`;
    const space = head.search(/\s\S*$/);
    return `${(space > 0 ? head.slice(0, space) : head).replace(/[\s,;:]+$/, '')} …`;
}

// The largest font size (from maxPt down to minPt) at which `text` fits a box,
// allowing for the box's inner margins. If it does not fit even at minPt the
// text is cut at a word and `cut` is true.
export function fitText(text, widthIn, heightIn, maxPt, minPt, bold = false) {
    const w = widthIn - 0.2, h = heightIn - 0.1;
    let t = String(text || '').trim();
    for (let pt = maxPt; pt >= minPt; pt -= 0.5) {
        if (textHeight(t, w, pt, bold) <= h) return { text: t, fontSize: pt, cut: false };
    }
    let max = t.length;
    while (max > 20 && textHeight(t, w, minPt, bold) > h) {
        max = Math.floor(max * 0.94);
        t = cutAtWord(text, max);
    }
    return { text: t, fontSize: minPt, cut: true };
}

// Splits table rows into slides so that no row crosses a slide edge.
// `rows` are arrays of strings; returns [{ rows, heights }].
export function paginateRows(rows, colW, pt, availableIn, minRowIn = 0.3) {
    const pages = [];
    let page = { rows: [], heights: [] }, used = 0;
    let cut = false;
    rows.forEach(r => {
        const need = Math.max(minRowIn, ...r.map((cell, i) => textHeight(cell, colW[i] - 0.2, pt) + 0.12));
        // A row taller than a whole slide: its longest cells are cut at a word
        // so the text ends inside the slide instead of running off it (F3).
        if (need > availableIn) {
            r = r.map((cell, i) => {
                if (textHeight(cell, colW[i] - 0.2, pt) + 0.12 <= availableIn) return cell;
                cut = true;
                return fitText(cell, colW[i], availableIn - 0.02, pt, pt).text;
            });
        }
        const h = Math.min(availableIn, need);
        if (page.rows.length && used + h > availableIn) { pages.push(page); page = { rows: [], heights: [] }; used = 0; }
        page.rows.push(r); page.heights.push(h); used += h;
    });
    if (page.rows.length) pages.push(page);
    pages.cut = cut;
    return pages;
}
