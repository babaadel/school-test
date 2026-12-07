// Cloudflare Pages Function: POST /api/read-grades
// تقرأ صورة ورقة نقط مكتوبة بخط اليد وتعيد جدولًا منظَّمًا (يُراجَع في نافذة «لصق الدرجات» قبل التدوين).
// الإعداد في Cloudflare Pages ← Settings ← Variables and Secrets:
//   ANTHROPIC_API_KEY  (سرّي، إلزامي)
//   AI_MODEL           (اختياري، الافتراضي claude-sonnet-5-5)
//   DAILY_LIMIT        (اختياري، عدد الصور اليومي لكل مستخدم، الافتراضي 40؛ يعمل فقط مع ربط KV باسم GRADES_KV)
//   FIREBASE_API_KEY   (اختياري، الافتراضي مفتاح الويب العام لمشروع مدرستي)

const FB_KEY_DEFAULT = 'AIzaSyAQJ4eAhCeCtkzlxXrlkZLDQyxqISOtDX8';
const MAX_B64 = 5_500_000;            // ≈ 4 ميغابايت صورة
const MIMES = ['image/jpeg', 'image/png', 'image/webp'];

const SYSTEM = [
  'You read photos of handwritten school grade sheets (Arabic or French, Mauritanian primary school) and transcribe them into structured JSON.',
  'Rules:',
  '- Output ONLY one JSON object, no prose, no markdown fences.',
  '- Each student row: an identifier (call number "رقم النداء" if the sheet has one, otherwise the student name as written) and one value per grade column.',
  '- Keep columns in the order a reader of the sheet meets them: for Arabic (right-to-left) sheets start from the rightmost grade column. Put each column title in "headers" exactly as written.',
  '- Convert Arabic-Indic digits to Western digits. Use "." for decimals (12,5 -> "12.5"). Values are plain numbers only (no units, no "/20").',
  '- NEVER guess. If a digit or value is unclear, ambiguous (1 vs 7, 4 vs 9, 0 vs 6, 5 vs 0, 3 vs 8), crossed out, overwritten or smudged, set that value to your best reading and mark it uncertain in "u" (1). If it cannot be read at all, use null and mark it uncertain.',
  '- Empty cells (student absent / not graded) are null with u=0 only if the cell is clearly blank.',
  '- Ignore title lines, dates, signatures, total/average rows and the teacher\'s own totals. Do not invent rows. Keep the sheet order.',
  '- If a value is greater than the maximum you are told, still transcribe it but mark it uncertain.',
  'JSON shape: {"idType":"number"|"name"|"none","headers":[string],"rows":[{"id":string,"v":[string|null],"u":[0|1]}],"notes":string}',
  '"idType":"none" means the sheet has no identifier column (just a list of grades in order); then use "id":"" for every row.',
  '"notes": one short sentence in Arabic about anything the teacher should double-check (e.g. photo blurry, a column cut off, rows skipped). Empty string if nothing.',
].join('\n');

const json = (o, status = 200) => new Response(JSON.stringify(o), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

const AR = '٠١٢٣٤٥٦٧٨٩', FA = '۰۱۲۳۴۵۶۷۸۹';
const digits = (s) => String(s).replace(/[٠-٩]/g, (c) => AR.indexOf(c)).replace(/[۰-۹]/g, (c) => FA.indexOf(c));

export function cleanValue(x) {
  if (x === null || x === undefined) return null;
  const t = digits(x).replace(/\s/g, '').replace(/[٫،,]/g, '.');
  return /^\d{1,3}(\.\d{1,2})?$/.test(t) ? t : null;
}

export function sanitize(raw, max) {
  const out = { idType: 'none', headers: [], rows: [], notes: '' };
  if (!raw || typeof raw !== 'object') return out;
  out.idType = ['number', 'name', 'none'].includes(raw.idType) ? raw.idType : 'none';
  out.headers = (Array.isArray(raw.headers) ? raw.headers : []).slice(0, 12).map((h) => String(h == null ? '' : h).slice(0, 60));
  out.notes = String(raw.notes || '').slice(0, 300);
  const rows = Array.isArray(raw.rows) ? raw.rows.slice(0, 300) : [];
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const src = Array.isArray(r.v) ? r.v.slice(0, 12) : [];
    const flags = Array.isArray(r.u) ? r.u : [];
    const v = [], u = [];
    src.forEach((x, i) => {
      const c = cleanValue(x);
      let low = flags[i] ? 1 : 0;
      if (x !== null && x !== undefined && String(x).trim() !== '' && c === null) low = 1;   // نص غير رقمي
      if (c !== null && max && Number(c) > max) low = 1;                                      // فوق الحد الأقصى
      v.push(c);
      u.push(low);
    });
    const id = digits(r.id == null ? '' : r.id).trim().slice(0, 60);
    out.rows.push({ id, v, u });
  }
  return out;
}

async function verifyToken(idToken, env) {
  try {
    const key = env.FIREBASE_API_KEY || FB_KEY_DEFAULT;
    const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(key), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });
    if (!r.ok) return null;
    const j = await r.json();
    const u = j && j.users && j.users[0];
    return u && !u.disabled ? String(u.localId) : null;
  } catch (_) { return null; }
}

async function underLimit(env, uid) {
  const kv = env.GRADES_KV;
  if (!kv) return true;
  const lim = parseInt(env.DAILY_LIMIT, 10) || 40;
  const k = 'rl:' + uid + ':' + new Date().toISOString().slice(0, 10);
  const n = parseInt(await kv.get(k), 10) || 0;
  if (n >= lim) return false;
  await kv.put(k, String(n + 1), { expirationTtl: 172800 });
  return true;
}

export async function onRequestPost({ request, env }) {
  if (!env.ANTHROPIC_API_KEY) return json({ error: 'not_configured' }, 503);

  const m = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') || '');
  const uid = m ? await verifyToken(m[1], env) : null;
  if (!uid) return json({ error: 'auth' }, 401);

  const len = parseInt(request.headers.get('content-length') || '0', 10);
  if (len > MAX_B64 + 4000) return json({ error: 'size' }, 413);
  let body;
  try { body = await request.json(); } catch (_) { return json({ error: 'bad_request' }, 400); }
  const img = body && typeof body.image === 'string' ? body.image : '';
  const mime = body && body.mime;
  if (!img || img.length > MAX_B64 || !MIMES.includes(mime) || !/^[A-Za-z0-9+/=]+$/.test(img.slice(0, 200))) {
    return json({ error: img.length > MAX_B64 ? 'size' : 'bad_request' }, img.length > MAX_B64 ? 413 : 400);
  }
  const expected = Math.max(0, Math.min(500, parseInt(body.expected, 10) || 0));
  const max = Math.max(0, Math.min(1000, Number(body.max) || 0));

  if (!(await underLimit(env, uid))) return json({ error: 'limit' }, 429);

  const ask = 'Transcribe this grade sheet.' +
    (expected ? ' The class has ' + expected + ' students.' : '') +
    (max ? ' The maximum grade of the first grade column is ' + max + '.' : '');
  let r;
  try {
    r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: env.AI_MODEL || 'claude-sonnet-5-5',
        max_tokens: 4000,
        system: SYSTEM,
        messages: [{ role: 'user', content: [
          { type: 'image', source: { type: 'base64', media_type: mime, data: img } },
          { type: 'text', text: ask },
        ] }],
      }),
    });
  } catch (_) { return json({ error: 'ai', msg: 'network' }, 502); }
  if (!r.ok) return json({ error: 'ai', msg: 'status ' + r.status }, 502);

  let text = '';
  try { const j = await r.json(); text = (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(''); } catch (_) { /* ignore */ }
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  let raw = null;
  try { raw = JSON.parse(text.slice(a, b + 1)); } catch (_) { /* ignore */ }
  if (!raw || !Array.isArray(raw.rows)) return json({ error: 'parse' }, 502);

  return json({ ok: true, ...sanitize(raw, max) });
}

export const onRequest = () => json({ error: 'method' }, 405);
