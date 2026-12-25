// The export libraries (PowerPoint, PDF, image capture) are about 445 KB
// compressed. They are fetched the first time someone exports, not on every
// visit. Each keeps its fingerprint (integrity): if a version changes here,
// the hash must change too, and the same address must stay in sw.js
// CDN_ASSETS so exports still work offline once the app has been installed.
const LIBS = {
    pptx: {
        global: 'PptxGenJS',
        src: 'https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js',
        integrity: 'sha384-Cck14aA9cifjYolcnjebXRfWGkz5ltHMBiG4px/j8GS+xQcb7OhNQWZYyWjQ+UwQ'
    },
    html2pdf: {
        global: 'html2pdf',
        src: 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js',
        integrity: 'sha384-Yv5O+t3uE3hunW8uyrbpPW3iw6/5/Y7HitWJBLgqfMoA36NogMmy+8wWZMpn3HWc'
    },
    html2canvas: {
        global: 'html2canvas',
        src: 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
        integrity: 'sha384-ZZ1pncU3bQe8y31yfZdMFdSpttDoPmOZg2wguVK9almUodir1PghgT0eY7Mrty8H'
    }
};

const pending = {};

// Resolves true once the library is ready to use, false if it could not be
// fetched (offline before the app has cached it, or the file was refused).
export function isExportLibReady(name) {
    const lib = LIBS[name];
    return !!lib && typeof window[lib.global] !== 'undefined';
}

export function loadExportLib(name) {
    const lib = LIBS[name];
    if (!lib) return Promise.resolve(false);
    if (typeof window[lib.global] !== 'undefined') return Promise.resolve(true);
    if (pending[name]) return pending[name];
    pending[name] = new Promise(resolve => {
        const s = document.createElement('script');
        s.src = lib.src;
        s.integrity = lib.integrity;
        s.crossOrigin = 'anonymous';
        // A request that hangs (a slow or filtering hospital network) gives
        // up after 25 seconds instead of leaving the export waiting for ever.
        const timer = setTimeout(() => { s.remove(); resolve(false); }, 25000);
        s.onload = () => { clearTimeout(timer); resolve(typeof window[lib.global] !== 'undefined'); };
        s.onerror = () => { clearTimeout(timer); s.remove(); resolve(false); };
        document.head.appendChild(s);
    }).then(ok => { if (!ok) delete pending[name]; return ok; });
    return pending[name];
}
