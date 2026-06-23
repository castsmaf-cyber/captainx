/* ═══════════════════════════════════════════════════════════
   Captain X — Service Worker v3
   • Network-First caching (cache bust on update)
   • Real GPS tracking accumulator (watchPosition path points)
   • Persistent Notification with trip action buttons
   ═══════════════════════════════════════════════════════════ */

const CACHE_NAME = 'captainx-v13';
const ACTIVE_SHIFT_KEY = 'captainx_active_shift_v1';

/* ── Install: skip waiting immediately ── */
self.addEventListener('install', () => self.skipWaiting());

/* ── Activate: claim clients + clear old caches ── */
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

/* ── Fetch: Network-First ── */
self.addEventListener('fetch', e => {
  if(e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request)
      .then(res => {
        const clone = res.clone();
        caches.open(CACHE_NAME).then(c => c.put(e.request, clone));
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});

/* ── Message from page: SKIP_WAITING ── */
self.addEventListener('message', e => {
  if(e.data?.type === 'SKIP_WAITING') self.skipWaiting();

  /* ── GPS watchPosition accumulation ──
     الصفحة بتبعت نقطة GPS كل ثانية →
     السيرفس ووركر يضيفها على الرحلة الجارية في localStorage ──
     ملاحظة: SW مش بيقدر يقرأ localStorage مباشرة,
     بس بيبعت الرسالة للـ client عشان يحدّث ── */
  if(e.data?.type === 'GPS_POINT'){
    const { lat, lng, acc, ts } = e.data;
    self.clients.matchAll({ includeUncontrolled: true }).then(clients => {
      clients.forEach(c => c.postMessage({ type: 'SW_GPS_POINT', lat, lng, acc, ts }));
    });
  }

  /* ── أمر من الصفحة: أطلع إشعار الرحلة ── */
  if(e.data?.type === 'SHOW_TRIP_NOTIFICATION'){
    _showTripNotification(e.data.phase, e.data.tripNum, e.data.rideKm, e.data.goKm, e.data.waitMins);
  }

  /* ── أمر من الصفحة: امسح الإشعار ── */
  if(e.data?.type === 'CLOSE_TRIP_NOTIFICATION'){
    self.registration.getNotifications({ tag: 'captainx-trip' })
      .then(ns => ns.forEach(n => n.close()));
  }
});

/* ══════════════════════════════════════════════
   NOTIFICATION BUILDER
   ══════════════════════════════════════════════ */
function _showTripNotification(phase, tripNum, rideKm=0, goKm=0, waitMins=0){
  const phaseConfig = {
    idle: {
      title: '🔵 Captain X — جاهز لرحلة جديدة',
      body:  `رحلات منجزة: ${tripNum} | اضغط للبدء`,
      actions: [
        { action: 'trip_go',  title: '🧭 التوجه للعميل' }
      ]
    },
    going: {
      title: '🟡 في الطريق للعميل',
      body:  `مسافة التوجه: ${goKm.toFixed(2)} كم حتى الآن`,
      actions: [
        { action: 'trip_arrived', title: '📍 وصلت للعميل' },
        { action: 'trip_cancel',  title: '⛔ إلغاء'        }
      ]
    },
    waiting: {
      title: '🔵 انتظار العميل',
      body:  `وقت الانتظار: ${waitMins} دقيقة`,
      actions: [
        { action: 'trip_start',  title: '🚀 بدء الرحلة' },
        { action: 'trip_cancel', title: '⛔ إلغاء'       }
      ]
    },
    riding: {
      title: '🟢 الرحلة جارية — الزبون راكب!',
      body:  `مسافة الرحلة: ${rideKm.toFixed(2)} كم حتى الآن`,
      actions: [
        { action: 'trip_end',    title: '🏁 إنهاء الرحلة' },
        { action: 'trip_cancel', title: '⛔ إلغاء'          }
      ]
    }
  };

  const cfg = phaseConfig[phase] || phaseConfig.idle;

  self.registration.showNotification(cfg.title, {
    tag:     'captainx-trip',          // يحل محل الإشعار القديم دايماً
    renotify: false,
    body:    cfg.body,
    icon:    './icon-192.png',
    badge:   './icon-192.png',
    silent:  true,                     // بلا صوت — الإشعار بيتحدث كل ثانية
    actions: cfg.actions,
    data:    { phase, tripNum }
  });
}

/* ══════════════════════════════════════════════
   NOTIFICATION CLICK HANDLER
   زرار اتضغط جوه الإشعار من بره التطبيق
   ══════════════════════════════════════════════ */
self.addEventListener('notificationclick', e => {
  e.notification.close();

  const action = e.action;        // 'trip_go' | 'trip_arrived' | ...
  const phase  = e.notification.data?.phase;

  /* لو ضغط على الإشعار نفسه (مش زرار) → افتح التطبيق */
  if(!action){
    e.waitUntil(
      self.clients.matchAll({ type:'window', includeUncontrolled:true }).then(clients => {
        const existing = clients.find(c => c.url.includes('index.html') || c.url.endsWith('/'));
        if(existing){ existing.focus(); return; }
        self.clients.openWindow('./index.html');
      })
    );
    return;
  }

  /* ── بعت الأكشن للصفحة عشان تنفّذه ── */
  e.waitUntil(
    self.clients.matchAll({ type:'window', includeUncontrolled:true }).then(clients => {
      const appClient = clients.find(c => c.url.includes('index.html') || c.url.endsWith('/'));
      if(appClient){
        appClient.focus();
        appClient.postMessage({ type: 'NOTIFICATION_ACTION', action });
      } else {
        /* التطبيق مقفول → افتحه وبعت الأكشن بعد ما يفتح */
        self.clients.openWindow('./index.html?sw_action=' + action);
      }
    })
  );
});
