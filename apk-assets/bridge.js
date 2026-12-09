/* مدرستي: جسر الأندرويد. يُحقن في نسخة الـAPK وقت البناء فقط (apk-assets/prepare.py).
   حيث لا يوجد window.AndroidApp (أي في المتصفح) لا يغيّر أي سلوك. */
(function(){
  var A=function(){return window.AndroidApp||null;};
  /* 1) الطباعة: نافذة WebView لا تنفّذ window.print فنفتح نافذة الطباعة في أندرويد (طابعة أو حفظ PDF) */
  var _print=typeof window.print==='function'?window.print.bind(window):function(){};
  window.print=function(){
    var a=A();
    if(a&&a.printPage){try{a.printPage(document.title||'مدرستي');return;}catch(e){}}
    return _print();
  };
  /* 2) الحفظ: كل تنزيل يتم برابط download من نوع blob (PDF، نسخة احتياطية، نتائج، كشف) يُمرَّر إلى التطبيق ليحفظه في «التنزيلات» */
  var blobs=new Map();
  var _cu=URL.createObjectURL.bind(URL),_ru=URL.revokeObjectURL.bind(URL);
  URL.createObjectURL=function(o){var u=_cu(o);try{if(o instanceof Blob)blobs.set(u,o);}catch(e){}return u;};
  URL.revokeObjectURL=function(u){setTimeout(function(){blobs['delete'](u);try{_ru(u);}catch(e){}},60000);};
  function saveBlob(blob,name){
    var a=A();if(!a||!a.saveBegin)return false;
    try{a.saveBegin(name,blob.type||'application/octet-stream');}catch(e){return false;}
    var CH=393216,pos=0; /* مضاعف 3 ليكون كل جزء base64 مستقلًا */
    (function next(){
      if(pos>=blob.size){try{a.saveEnd();}catch(e){}return;}
      var fr=new FileReader();
      fr.onload=function(){try{a.saveChunk(String(fr.result).split(',')[1]||'');}catch(e){}pos+=CH;next();};
      fr.onerror=function(){try{a.saveAbort();}catch(e){}};
      fr.readAsDataURL(blob.slice(pos,pos+CH));
    })();
    return true;
  }
  function tryDl(el){
    if(!A()||!el||el.tagName!=='A'||!el.hasAttribute('download')||!/^blob:/.test(el.href))return false;
    var b=blobs.get(el.href);if(!b)return false;
    return saveBlob(b,el.getAttribute('download')||'file');
  }
  var _click=HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click=function(){if(tryDl(this))return;return _click.apply(this,arguments);};
  var _disp=EventTarget.prototype.dispatchEvent;
  HTMLAnchorElement.prototype.dispatchEvent=function(ev){if(ev&&ev.type==='click'&&tryDl(this))return true;return _disp.call(this,ev);};
  /* 3) الروابط الخارجية (واتساب وغيره) تُفتح في التطبيق المناسب بدل أن تحلّ محل التطبيق */
  var _open=typeof window.open==='function'?window.open.bind(window):null;
  window.open=function(u){
    var a=A();
    if(a&&a.openUrl&&typeof u==='string'&&/^(https?:|mailto:|tel:|whatsapp:)/i.test(u)){try{a.openUrl(u);return null;}catch(e){}}
    return _open?_open.apply(window,arguments):null;
  };
  /* 4) داخل التطبيق كل الملفات محلية: نخفي بطاقة «العمل دون إنترنت» لأنها لا لزوم لها */
  var st=document.createElement('style');
  st.textContent='.dash-item[data-pg=offline]{display:none!important}';
  (document.head||document.documentElement).appendChild(st);
  /* 5) تحديث التطبيق: يقارن رقم بناء هذه النسخة (يُحقن وقت البناء) برقم آخر نسخة منشورة (apk-latest في Releases)،
        فإن وُجدت أحدث يظهر شريط برتقالي أعلى الشاشة؛ الضغط عليه يفتح تنزيل الملف لتثبيته فوق النسخة الحالية. */
  (function(){
    var mine=parseInt(window.__APK_BUILD__,10)||0;
    if(!mine||!A())return;
    var REPO='babaadel/school-test',DL='https://github.com/'+REPO+'/releases/download/apk-latest/madrassety.apk';
    var last=0,shown=false;
    function show(){
      if(shown||!document.body)return;shown=true;
      var b=document.createElement('div');b.id='apk-upd-bar';
      b.style.cssText='position:fixed;top:0;left:0;right:0;z-index:100000;background:#b45309;color:#fff;padding:calc(10px + env(safe-area-inset-top)) 14px 10px 40px;text-align:center;font-size:14px;font-weight:700;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.3);direction:rtl';
      b.textContent='🔄 يتوفّر تحديث جديد للتطبيق — اضغط هنا للتنزيل ثم ثبّته';
      b.onclick=function(){try{window.open(DL);}catch(e){}};
      var x=document.createElement('span');x.textContent='✕';
      x.style.cssText='position:absolute;left:0;top:0;bottom:0;display:flex;align-items:center;padding:0 14px;font-size:16px';
      x.onclick=function(ev){ev.stopPropagation();if(b.parentNode)b.parentNode.removeChild(b);};
      b.appendChild(x);document.body.appendChild(b);
    }
    function check(){
      if(shown||navigator.onLine===false)return;
      last=Date.now();
      try{
        fetch('https://api.github.com/repos/'+REPO+'/releases/tags/apk-latest',{cache:'no-store'})
          .then(function(r){return r.ok?r.json():null;})
          .then(function(j){var m=j&&/build:(\d+)/.exec(j.body||'');if(m&&parseInt(m[1],10)>mine)show();})
          .catch(function(){});
      }catch(e){}
    }
    setTimeout(check,4000);
    setInterval(function(){if(!document.hidden)check();},30*60*1000);
    document.addEventListener('visibilitychange',function(){if(!document.hidden&&Date.now()-last>10*60*1000)check();});
  })();
})();
