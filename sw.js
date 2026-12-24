// Service worker (v2 / Firebase): يفتح التطبيق دون إنترنت. لا يعترض أي طلب إلى Firebase أبداً.
const V='madrassety-v2-147';
// مكتبات Firebase والخطوط في مخزن مستقل يبقى بين التحديثات (كانت تُحذف مع كل إصدار فتُحمَّل من جديد وتبطئ أول دخول)
const X='madrassety-ext-v1';
// وثائق المعلم (صفحات مصوَّرة كبيرة): تُحمَّل مرة واحدة وتبقى بين التحديثات ولا تُجلب من جديد
const D='madrassety-docs-v1';
const CORE=['./','index.html','manifest.json','logo.png','icon-192.png','icon-512.png','icon-maskable-512.png'];
// صفحة تُعرض عند فتح التطبيق دون إنترنت وقبل أن يُحفظ أي شيء في المخزن (بدل الخطأ ERR_FAILED)
const OFFLINE='<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>مدرستي</title></head><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#1a3a2a;color:#fff;font-family:Tahoma,Arial,sans-serif;text-align:center;padding:24px;box-sizing:border-box"><div style="max-width:340px;line-height:1.9"><h1 style="margin:0 0 8px">مدرستي</h1><p>تعذّر فتح التطبيق الآن.</p><p>يحتاج الفتح الأول إلى اتصال بالإنترنت. بعد ذلك يعمل التطبيق دون إنترنت.</p><button onclick="location.reload()" style="margin-top:16px;background:#c9a227;color:#1a3a2a;border:0;border-radius:12px;padding:12px 28px;font-size:16px;font-weight:700;font-family:inherit">إعادة المحاولة</button></div></body></html>';
const CACHE_HOSTS=['www.gstatic.com','fonts.googleapis.com','fonts.gstatic.com','cdnjs.cloudflare.com'];
const FIXED_HOSTS=['www.gstatic.com','fonts.gstatic.com'];   // ملفات بنسخ محدّدة لا تتغير: تُقدَّم من المخزن دون إعادة جلب
self.addEventListener('install',e=>{
  e.waitUntil(caches.open(V).then(c=>Promise.all(CORE.map(u=>c.add(u).catch(()=>{})))).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V&&k!==X&&k!==D).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET')return;
  const u=new URL(req.url);
  const same=u.origin===self.location.origin;
  if(same&&u.pathname.indexOf('/docs/')>=0){
    if(req.headers.get('range'))return;   // طلبات الأجزاء (PDF) مباشرة من الشبكة
    e.respondWith(caches.open(D).then(async c=>{
      const hit=await c.match(req,{ignoreSearch:true});
      if(hit)return hit;
      try{const r=await fetch(req);if(r&&r.status===200)c.put(req,r.clone()).catch(()=>{});return r;}catch(_){return Response.error();}
    }));
    return;
  }
  if(same&&u.pathname.indexOf('/plans/')>=0){   // دروس الكتب: تُقدَّم من المخزن الدائم فورًا وتُحدَّث في الخلفية (محتواها يتغير مع التصحيحات) فلا تُحذف مع كل إصدار
    e.respondWith(caches.open(D).then(async c=>{
      const hit=await c.match(req,{ignoreSearch:true});
      const net=fetch(req).then(r=>{if(r&&r.status===200)c.put(req,r.clone()).catch(()=>{});return r;}).catch(()=>null);
      if(hit){e.waitUntil(net);return hit;}
      return (await net)||Response.error();
    }));
    return;
  }
  if(same&&/\/anthem\.mp3$/.test(u.pathname)){   // النشيد الوطني: يُحمَّل مرة واحدة ويبقى بين التحديثات (ويعمل دون إنترنت بعدها)
    if(req.headers.get('range'))return;
    e.respondWith(caches.open(D).then(async c=>{
      const hit=await c.match(req,{ignoreSearch:true});
      if(hit)return hit;
      try{const r=await fetch(req);if(r&&r.status===200)c.put(req,r.clone()).catch(()=>{});return r;}catch(_){return Response.error();}
    }));
    return;
  }
  if(same&&u.pathname.indexOf('/lib/pdfjs/')>=0){   // قارئ PDF المحلي: ملفات ثابتة كبيرة تُحمَّل مرة واحدة وتبقى بين التحديثات
    e.respondWith(caches.open(D).then(async c=>{
      const hit=await c.match(req,{ignoreSearch:true});
      if(hit)return hit;
      try{const r=await fetch(req);if(r&&r.status===200)c.put(req,r.clone()).catch(()=>{});return r;}catch(_){return Response.error();}
    }));
    return;
  }
  if(!same&&!CACHE_HOSTS.includes(u.hostname))return;   // Firebase (googleapis.com) وغيره: مباشرة من الشبكة
  e.respondWith(caches.open(same?V:X).then(async c=>{
    const key=req.mode==='navigate'?'index.html':req;
    const hit=await c.match(key,{ignoreSearch:true});
    if(hit&&!same&&FIXED_HOSTS.includes(u.hostname))return hit;
    const net=fetch(req).then(r=>{if(r&&(r.ok||r.type==='opaque'))c.put(key,r.clone());return r;}).catch(()=>null);
    if(hit){e.waitUntil(net);return hit;}
    const r=await net;
    if(r)return r;
    if(req.mode==='navigate')return (await c.match('index.html'))||(await c.match('./'))||new Response(OFFLINE,{status:503,headers:{'Content-Type':'text/html; charset=utf-8'}});
    return Response.error();
  }));
});
