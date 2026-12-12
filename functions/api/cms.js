// Cloudflare Pages Function  ->  melayani  /api/cms
// Binding & variabel (Pages > Settings):
//   BUCKET            : R2 bucket binding (insos-cms)
//   ADMIN_PIN         : secret, PIN admin
//   LEGACY_CMS_URL    : (opsional, sekali pakai) mis. https://situslama.netlify.app/api/cms

const DATA_KEY = "insos-cms/site-content.json";

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

async function pinEquals(a, b) {
  const enc = new TextEncoder();
  const [da, db] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(String(a ?? ""))),
    crypto.subtle.digest("SHA-256", enc.encode(String(b ?? ""))),
  ]);
  const x = new Uint8Array(da), y = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

function isSameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

// ---- MIGRASI SEKALI JALAN (hapus setelah data pindah) ----
// Jika R2 kosong, ambil data dari situs Netlify lama lalu salin ke R2.
async function legacyData(env) {
  if (!env.LEGACY_CMS_URL) return null;
  try {
    const res = await fetch(env.LEGACY_CMS_URL, { headers: { "Cache-Control": "no-store" } });
    const body = await res.json();
    return body?.data || null;
  } catch {
    return null;
  }
}
// ----------------------------------------------------------

export async function onRequest({ request, env }) {
  if (!env.BUCKET) {
    return json({ ok: false, error: "R2 binding 'BUCKET' belum dipasang" }, 500);
  }

  if (request.method === "GET") {
    try {
      const obj = await env.BUCKET.get(DATA_KEY);
      let data = obj ? await obj.json() : null;
      if (!data) {
        data = await legacyData(env);
        if (data) await env.BUCKET.put(DATA_KEY, JSON.stringify(data), {
          httpMetadata: { contentType: "application/json" },
        });
      }
      return json({ ok: true, data: data || null });
    } catch (err) {
      return json({ ok: false, error: err.message }, 500);
    }
  }

  if (request.method === "POST") {
    if (!isSameOrigin(request)) return json({ ok: false, error: "Forbidden origin" }, 403);
    try {
      if (!env.ADMIN_PIN) return json({ ok: false, error: "ADMIN_PIN belum diatur di server" }, 500);
      const body = await request.json();
      if (!body || !(await pinEquals(body.pin, env.ADMIN_PIN))) {
        return json({ ok: false, error: "PIN Admin salah" }, 401);
      }
      if (body.action === "verify") return json({ ok: true, verified: true });
      if (!body.data || typeof body.data !== "object") {
        return json({ ok: false, error: "Data tidak valid" }, 400);
      }
      await env.BUCKET.put(DATA_KEY, JSON.stringify(body.data), {
        httpMetadata: { contentType: "application/json" },
      });
      return json({ ok: true });
    } catch (err) {
      return json({ ok: false, error: err.message }, 500);
    }
  }

  return json({ ok: false, error: "Method not allowed" }, 405);
}
