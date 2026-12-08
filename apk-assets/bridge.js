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
})();
