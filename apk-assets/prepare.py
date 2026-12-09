#!/usr/bin/env python3
"""يجهّز مجلد www لبناء APK «مدرستي» (Capacitor) من ملفات الموقع الحالية دون تعديل أي ملف في المستودع.

الاستعمال: python3 apk-assets/prepare.py <مجلد المستودع> <مجلد الخرج www>

كل تعديل يُتحقَّق من وجود نصه الأصلي مرة واحدة بالضبط؛ إن تغيّر index.html بما يكسر أحدها يفشل البناء
بدل أن يخرج APK معطوب."""
import os
import re
import shutil
import sys
from pathlib import Path

root = Path(sys.argv[1]).resolve()
out = Path(sys.argv[2]).resolve()
if out.exists():
    shutil.rmtree(out)
out.mkdir(parents=True)

s = (root / 'index.html').read_text(encoding='utf-8')


def rep(text, old, new, count=1):
    n = text.count(old)
    if n != count:
        sys.exit('تعذّر التجهيز: وُجد النص %d مرة بدل %d: %r' % (n, count, old[:90]))
    return text.replace(old, new)


# 1) Firebase: كانت تُحمَّل من الإنترنت عند كل فتح؛ تصير حزمة محلية (fb/firebase-bundle.js تُبنى في خطوة لاحقة)
a = s.find("const B='https://www.gstatic.com/firebasejs/")
if a < 0:
    sys.exit('تعذّر التجهيز: كتلة استيراد Firebase غير موجودة')
b = s.find(']);', a) + 3
seg = s[a:b]
m = re.search(r'firebasejs/([0-9][0-9.]*)/', seg)
if not m or 'firebase-app.js' not in seg or 'firebase-auth.js' not in seg or 'firebase-firestore.js' not in seg:
    sys.exit('تعذّر التجهيز: شكل كتلة Firebase تغيّر')
fb_version = m.group(1)
s = s[:a] + "const {A,Au,Fs}=await import('./fb/firebase-bundle.js');" + s[b:]
(out / 'fb').mkdir()
(out / 'fb' / 'VERSION').write_text(fb_version, encoding='utf-8')

# 2) مكتبتا PDF محليتان (تُنزَّلان وقت البناء إلى www/lib)
s = rep(s, 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js', 'lib/html2canvas.min.js', 2)
s = rep(s, 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', 'lib/jspdf.umd.min.js', 2)

# 3) لا عامل خدمة داخل التطبيق (الملفات محلية) ولا تنزيل تلقائي للعمل دون إنترنت
s = rep(s, "if('serviceWorker' in navigator){", "if('serviceWorker' in navigator&&!window.Capacitor){")
s = rep(s, "if(offAutoDone||role==='none'", "if(window.Capacitor||offAutoDone||role==='none'")

# 4) زر «PDF الأصلي»: ملفات PDF الكبيرة ليست داخل التطبيق فتُفتح من الموقع عند وجود إنترنت
s = rep(s, "document.getElementById('td-pdf').href=d.pdf;", "document.getElementById('td-pdf').href=(window.Capacitor?'https://madrassety.pages.dev/':'')+d.pdf;")

# 5) جسر الأندرويد أول سكربت في الصفحة
bridge = (root / 'apk-assets' / 'bridge.js').read_text(encoding='utf-8')
# رقم بناء هذه النسخة (رقم تشغيل الـworkflow) ليقارنه التطبيق برقم آخر نسخة منشورة فينبّه عند وجود أحدث
build = os.environ.get('APK_BUILD', '0')
if not build.isdigit():
    sys.exit('تعذّر التجهيز: APK_BUILD ليس رقمًا: %r' % build)
s = rep(s, '<script>window.fbReady=', '<script>window.__APK_BUILD__=' + build + ';' + bridge + '</script>\n<script>window.fbReady=')

(out / 'index.html').write_text(s, encoding='utf-8')

# ملفات التطبيق
for f in ('manifest.json', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'):
    shutil.copy2(root / f, out / f)
shutil.copytree(root / 'lib', out / 'lib', dirs_exist_ok=True)
shutil.copytree(root / 'plans', out / 'plans')
shutil.copytree(root / 'docs', out / 'docs', ignore=shutil.ignore_patterns('*.pdf'))

print('www جاهز، إصدار Firebase:', fb_version)
