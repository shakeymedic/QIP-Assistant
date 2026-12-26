// Single source of truth for the cache-busting version. Every cache name AND
// every logged version string below derives from this constant, so the two can
// never drift out of sync the way they previously did (constant said v3.24.0,
// the install/load log lines still said v3.15.17/v3.15.19).
const SW_VERSION = 'v3.70.0';
const CACHE_NAME = `rcem-qip-${SW_VERSION}`;
const STATIC_CACHE = `rcem-qip-static-${SW_VERSION}`;
const DYNAMIC_CACHE = `rcem-qip-dynamic-${SW_VERSION}`;

const STATIC_ASSETS = [
    '/',
    '/index.html',
    '/app.js',
    '/charts.js',
    '/renderers.js',
    '/export.js',
    '/state.js',
    '/utils.js',
    '/config.js',
    '/ai.js',
    '/ai-review.js',
    '/merge.js',
    '/signoff-trust.js',
    '/account-deletion.js',
    '/onboarding.js',
    '/supervisor.js',
    '/surveys.js',
    '/kaizen-export.js',
    '/a3-export.js',
    '/qip-lead.js',
    '/invites.js',
    '/project-metrics.js',
    '/data-entry.js',
    '/diagrams.js',
    '/audit-log.js',
    '/export-center.js',
    '/export-libs.js',
    '/pptx-layout.js',
    '/measures.js',
    '/emqiat.js',
    '/emqiat-shared.js',
    '/learn.js',
    '/patient-tracker.js',
    '/green-calculator.js',
    '/hints.js',
    '/qi-constants.js',
    '/idea-bank.js',
    '/aim-coach.js',
    '/next-step.js',
    '/page-banners.js',
    '/step-helpers.js',
    '/raci.js',
    '/modal-a11y.js',
    '/role-requests.js',
    '/styles.css',
    '/tailwind.bundle.css',
    '/privacy.html',
    '/delete-account.html',
    '/manifest.json',
    '/logo.png',
    '/icon-192.png',
    '/icon-192-maskable.png',
    '/icon-512-maskable.png'
];

// What the app cannot start without: its page, code and styles. (Icons and the
// two notice pages can be fetched later.)
const STARTUP_ASSETS = STATIC_ASSETS.filter(url => url === '/' || url === '/index.html' || /\.(js|css)$/.test(url));

const CDN_ASSETS = [
    'https://unpkg.com/lucide@1.59.0/dist/umd/lucide.min.js',
    'https://cdn.jsdelivr.net/npm/chart.js@4.5.1/dist/chart.umd.min.js',
    'https://cdn.jsdelivr.net/npm/chartjs-plugin-annotation@3.0.1/dist/chartjs-plugin-annotation.min.js',
    'https://cdn.jsdelivr.net/npm/driver.js@1.0.1/dist/driver.css',
    'https://cdn.jsdelivr.net/npm/driver.js@1.0.1/dist/driver.js.iife.js',
    'https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Merriweather:wght@300;400;700&display=swap',
    // The Firebase SDK the app imports. Without these stored, a phone with no signal
    // relied on the browser's own cache to start the app at all.
    'https://www.gstatic.com/firebasejs/10.13.0/firebase-app.js',
    'https://www.gstatic.com/firebasejs/10.13.0/firebase-auth.js',
    'https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js'
];

// The export libraries are fetched the first time someone exports
// (export-libs.js), not when the app installs. Once fetched they are kept with
// the app's own files, and carried over to the next version without another
// download, so exports keep working offline. Same addresses as export-libs.js.
const EXPORT_ASSETS = [
    'https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js',
    'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js'
];

// Files from Google's servers that never change (versioned Firebase SDK files, Google Fonts)
// and so are safe to keep. Everything else on those hosts is live data and is never cached.
function isStaticGoogleFile(url) {
    if (url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) return true;
    if (url.hostname === 'fonts.googleapis.com' && url.pathname.startsWith('/css')) return true;
    if (url.hostname === 'fonts.gstatic.com') return true;
    return false;
}

async function trimCache(cacheName, maxItems) {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length > maxItems) {
        await cache.delete(keys[0]);
        trimCache(cacheName, maxItems);
    }
}

self.addEventListener('install', (event) => {
    console.log(`[SW] Installing service worker ${SW_VERSION}...`);
    
    event.waitUntil(
        Promise.all([
            caches.open(STATIC_CACHE).then((cache) => {
                console.log('[SW] Caching static assets');
                // One at a time: addAll() stores nothing at all if a single file
                // fails, which would leave the app unable to open offline.
                const missing = [];
                return Promise.allSettled(STATIC_ASSETS.map(url =>
                    cache.add(url).catch(err => { missing.push(url); console.warn(`[SW] Failed to cache ${url}:`, err); })
                )).then(() => {
                    // An update with part of the app missing must not replace a
                    // version that works offline: stop here, and the browser
                    // keeps the old one and tries again later. (On a first
                    // visit there is nothing to protect, so keep what came.)
                    const needed = missing.filter(url => STARTUP_ASSETS.includes(url));
                    if (needed.length && self.registration.active) throw new Error(`Update not installed, could not fetch: ${needed.join(', ')}`);
                });
            }),
            // Kept with the app's own files, not in the trimmed dynamic cache, so they are never
            // evicted while the app is in use.
            caches.open(STATIC_CACHE).then((cache) => {
                console.log('[SW] Caching CDN assets');
                return Promise.allSettled(
                    CDN_ASSETS.map(url => 
                        fetch(url, { mode: 'cors' })
                            .then(response => {
                                if (!response.ok) throw new Error(`status ${response.status}`);
                                return cache.put(url, response);
                            })
                            .catch(err => {
                                console.warn(`[SW] Failed to cache ${url}:`, err);
                                // Same address, same file: keep the copy an earlier version holds.
                                return caches.match(url).then(hit => hit ? cache.put(url, hit) : null);
                            })
                    )
                );
            }),
            // Export libraries an earlier version already holds: copied, not downloaded.
            caches.open(STATIC_CACHE).then((cache) => Promise.allSettled(
                EXPORT_ASSETS.map(url => caches.match(url).then(hit => hit ? cache.put(url, hit) : null))
            ))
        ]).then(() => {
            console.log('[SW] Installation complete');
            return self.skipWaiting();
        })
    );
});

self.addEventListener('activate', (event) => {
    console.log('[SW] Activating service worker...');
    
    event.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames
                    .filter((cacheName) => {
                        return cacheName !== STATIC_CACHE && 
                               cacheName !== DYNAMIC_CACHE &&
                               cacheName.startsWith('rcem-qip-');
                    })
                    .map((cacheName) => {
                        console.log('[SW] Deleting old cache:', cacheName);
                        return caches.delete(cacheName);
                    })
            );
        }).then(() => {
            console.log('[SW] Activation complete');
            return self.clients.claim();
        })
    );
});

self.addEventListener('fetch', (event) => {
    const { request } = event;
    const url = new URL(request.url);
    
    if (request.method !== 'GET') {
        return;
    }
    
    if (isStaticGoogleFile(url)) {
        // Stored copy first (works offline), refreshed in the background.
        event.respondWith(
            caches.open(STATIC_CACHE).then((cache) => cache.match(request).then((hit) => {
                const network = fetch(request).then((response) => {
                    if (response && (response.ok || response.type === 'opaque')) cache.put(request, response.clone());
                    return response;
                });
                if (hit) {
                    event.waitUntil(network.catch(() => {}));
                    return hit;
                }
                return network;
            }))
        );
        return;
    }

    if (url.hostname.includes('firebaseio.com') || 
        url.hostname.includes('googleapis.com') ||
        url.hostname.includes('firebase') ||
        url.hostname.includes('gstatic.com') ||
        url.hostname.includes('identitytoolkit')) {
        return;
    }
    
    if (url.protocol === 'chrome-extension:') {
        return;
    }

    if (EXPORT_ASSETS.includes(request.url)) {
        event.respondWith(
            caches.open(STATIC_CACHE).then((cache) => cache.match(request.url).then((hit) => hit ||
                fetch(request).then((response) => {
                    if (response.ok) cache.put(request.url, response.clone());
                    return response;
                })
            ))
        );
        return;
    }
    
    if (request.mode === 'navigate') {
        event.respondWith(
            fetch(request)
                .then((response) => {
                    if (response.ok) {
                        const responseClone = response.clone();
                        // Stored without what follows the "?": a share link's
                        // address names the project and its owner, and must
                        // not stay behind on a shared computer.
                        caches.open(STATIC_CACHE).then((cache) => {
                            cache.put(url.pathname, responseClone);
                        });
                    }
                    return response;
                })
                .catch(async () => {
                    // Offline: the stored copy of that page (the privacy notice and
                    // the delete-account page are also reached as /privacy and
                    // /delete-account), otherwise the app itself.
                    return (await caches.match(request, { ignoreSearch: true }))
                        || (await caches.match(url.pathname.replace(/\/$/, '') + '.html'))
                        || caches.match('/index.html');
                })
        );
        return;
    }
    
    // The app's own files: stored copy first, refreshed in the background.
    // (This used to match every request, because '/' in the list became '' and
    // every address ends with ''.)
    if (url.origin === self.location.origin && STATIC_ASSETS.includes(url.pathname)) {
        event.respondWith(
            caches.match(request)
                .then((cachedResponse) => {
                    if (cachedResponse) {
                        fetch(request).then((response) => {
                            if (response.ok) {
                                caches.open(STATIC_CACHE).then((cache) => {
                                    cache.put(request, response);
                                });
                            }
                        }).catch(() => {});
                        return cachedResponse;
                    }
                    
                    return fetch(request).then((response) => {
                        if (response.ok) {
                            const responseClone = response.clone();
                            caches.open(STATIC_CACHE).then((cache) => {
                                cache.put(request, responseClone);
                            });
                        }
                        return response;
                    });
                })
        );
        return;
    }
    
    event.respondWith(
        caches.match(request)
            .then((cachedResponse) => {
                if (cachedResponse) {
                    return cachedResponse;
                }
                
                return fetch(request)
                    .then((response) => {
                        if (response.ok && (url.protocol === 'https:')) {
                            const responseClone = response.clone();
                            caches.open(DYNAMIC_CACHE).then((cache) => {
                                cache.put(request, responseClone);
                                trimCache(DYNAMIC_CACHE, 50);
                            });
                        }
                        return response;
                    })
                    .catch(() => {
                        return caches.match(request);
                    });
            })
    );
});

self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
    
    if (event.data && event.data.type === 'CLEAR_CACHE') {
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames.map((cacheName) => caches.delete(cacheName))
            );
        }).then(() => {
            if (event.ports && event.ports[0]) {
                event.ports[0].postMessage({ success: true });
            }
        });
    }
    
    if (event.data && event.data.type === 'GET_VERSION') {
        if (event.ports && event.ports[0]) {
            event.ports[0].postMessage({ version: CACHE_NAME });
        }
    }
});

self.addEventListener('sync', (event) => {
    if (event.tag === 'sync-data') {
        console.log('[SW] Background sync triggered');
    }
});

self.addEventListener('push', (event) => {
    if (event.data) {
        const data = event.data.json();
        const options = {
            body: data.body || 'QIP Assist notification',
            icon: '/logo.png',
            badge: '/logo.png',
            vibrate: [100, 50, 100],
            data: {
                dateOfArrival: Date.now(),
                primaryKey: 1
            }
        };
        
        event.waitUntil(
            self.registration.showNotification(data.title || 'QIP Assist', options)
        );
    }
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil(
        clients.openWindow('/')
    );
});

console.log(`[SW] Service worker loaded - ${SW_VERSION}`);
