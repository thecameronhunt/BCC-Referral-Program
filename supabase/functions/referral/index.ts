import { cardsFor, eventsFor, period, discountFor, ownedDiscount, norm, ownerReport, blockedReferralCode, checkoutName } from "./league.mjs";
const env = (k)=>{
    const v = Deno.env.get(k);
    if (!v) throw Error("Missing configuration: " + k);
    return v;
};
const base = ()=>env("SUPABASE_URL"), service = ()=>env("SUPABASE_SERVICE_ROLE_KEY");
const origin = "https://www.brickchurchcards.com";
const cors = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
    "Vary": "Origin"
};
class Problem extends Error {
    status;
    constructor(status, message){
        super(message), this.status = status;
    }
}
function fail(n, msg) {
    throw new Problem(n, msg);
}
const enc = encodeURIComponent;
async function db(path, method = "GET", body, prefer = "return=representation") {
    const r = await fetch(base() + "/rest/v1/" + path, {
        method,
        headers: {
            apikey: service(),
            Authorization: "Bearer " + service(),
            "Content-Type": "application/json",
            Prefer: prefer
        },
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (!r.ok) {
        if (r.status === 409) fail(409, "That code is unavailable. Try a different one or reopen your existing scorecard.");
        throw Error("Database returned " + r.status);
    }
    const s = await r.text();
    return s ? JSON.parse(s) : null;
}
async function sq(path, body, method = body ? "POST" : "GET") {
    const r = await fetch("https://api.squarespace.com" + path, {
        method,
        headers: {
            Authorization: "Bearer " + env("SQUARESPACE_API_KEY"),
            "User-Agent": "Brick Church Cards Referral League",
            "Content-Type": "application/json"
        },
        body: body ? JSON.stringify(body) : undefined
    });
    if (!r.ok) {
        if (r.status === 409) fail(409, "Code creation is pending or the code is in use. Try again.");
        console.error("Squarespace referral request", body ? "create" : "read", r.status);
        if(body) fail(503,"Your email is verified. Squarespace could not activate your code yet. Keep this page open and retry, or contact BCC.");
        throw Error("Commerce returned " + r.status);
    }
    return await r.json();
}
async function pages(path, key) {
    const rows = [];
    let url = path;
    const seen = new Set();
    while(url){
        if (seen.has(url)) throw Error("Repeated cursor");
        seen.add(url);
        const v = await sq(url);
        if (!Array.isArray(v[key]) || typeof v.pagination?.hasNextPage !== "boolean") throw Error("Unexpected commerce pagination");
        rows.push(...v[key]);
        if (v.pagination.hasNextPage && !v.pagination.nextPageCursor) throw Error("Missing cursor");
        url = v.pagination.hasNextPage ? path + "?cursor=" + enc(v.pagination.nextPageCursor) : "";
    }
    return rows;
}
async function members() {
    const all = [];
    for(let offset = 0;; offset += 500){
        const batch = await db("bcc_members?active=eq.true&order=code&select=code,alias,owner_email&limit=500&offset=" + offset);
        all.push(...batch);
        if (batch.length < 500) return all;
    }
}
async function refresh() {
    const stamp = new Date().toISOString(), ms = Date.parse(stamp);
    const [orders, tx, roster] = await Promise.all([
        pages("/1.0/commerce/orders", "result"),
        pages("/1.0/commerce/transactions", "documents"),
        members()
    ]);
    const ev = eventsFor(orders, tx, roster);
    const card = cardsFor(roster, ev, stamp);
    let lo = ms - 32 * 86400000, hi = ms;
    while(hi - lo > 1){
        const mid = Math.floor((hi + lo) / 2);
        if (period(mid).month === period(ms).month) hi = mid;
        else lo = mid;
    }
    const prev = new Date(lo).toISOString();
    if (period(lo).month >= "2026-12") {
        const s = cardsFor(roster, ev, prev);
        await db("bcc_snapshots?on_conflict=period", "POST", {
            period: "closed " + period(lo).month,
            reviewed_at: stamp,
            cards: s
        }, "resolution=ignore-duplicates,return=minimal");
    }
    await db("rpc/bcc_publish", "POST", {
        p_period: card.season,
        p_at: stamp,
        p_cards: card
    });
    return {
        reviewedAt: stamp,
        referrers: roster.length
    };
}
async function user(req) {
    const token = req.headers.get("Authorization");
    if (!token?.startsWith("Bearer ")) fail(401, "Confirm your email to continue.");
    const r = await fetch(base() + "/auth/v1/user", {
        headers: {
            apikey: service(),
            Authorization: token
        }
    });
    if (!r.ok) fail(401, "Please sign in again.");
    const u = await r.json();
    if (!u.email_confirmed_at || !u.email || !u.id) fail(403, "Confirm your email first.");
    return u;
}
const one = async (q)=>(await db("bcc_members?select=*&" + q + "&limit=1"))[0];
async function legacy(pass) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(pass)) fail(401, "That invite key did not open a scorecard.");
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("bcc-invite-v1:" + pass))), (b)=>b.toString(16).padStart(2, "0")).join("");
    const m = await one("invite_digest=eq." + digest);
    if (!m) fail(401, "That invite key did not open a scorecard.");
    return m;
}
async function isDashboardOwner(id) {
    return (await db("bcc_dashboard_owners?select=user_id&user_id=eq."+enc(id)+"&limit=1")).length===1;
}
async function card(m) {
    const season = period(Date.now()).quarter, snap = (await db("bcc_snapshots?select=cards&period=eq." + enc(season)))[0]?.cards;
    const stats = snap?.members[m.code] || {
        code: m.code,
        alias: m.alias,
        transactions: 0,
        thisMonth: 0,
        points: 0,
        rank: null
    };
    return {
        ...stats,
        season,
        board: snap?.board || [],
        asOf: snap?.asOf || null
    };
}
async function choose(u, wanted) {
    let m = await one("owner_id=eq." + enc(u.id));
    if (m?.active) return m;
    if (!m) {
        const code = String(wanted || "").trim().toUpperCase();
        if (!/^[A-Z0-9]{2,22}10$/.test(code)) fail(400, "Choose a name with 2 to 22 letters or numbers. We add 10 automatically.");
        if (blockedReferralCode(code)) fail(400, "Please choose a different referral code. Keep it family-friendly for the leaderboard.");
        const found = await sq("/v1/commerce/discounts?search=" + enc(code) + "&limit=1000");
        if (found.discounts.some((x)=>x.trigger?.promoCode?.toUpperCase() === code)) fail(409, "That code is already in use.");
        [m] = await db("bcc_members", "POST", {
            owner_id: u.id,
            owner_email: norm(u.email),
            alias: code,
            code
        });
    }
    const path = "/v1/commerce/discounts";
    let result = m.discount_id ? (await sq(path + "/" + enc(m.discount_id))).discount :
        (await sq(path + "?search=" + enc(m.code) + "&limit=1000")).discounts.find((x)=>x.trigger?.promoCode?.toUpperCase() === m.code);
    if (result && !ownedDiscount(result, m)) {
        // A concurrent request may already have saved the ID and renamed the discount.
        const latest = await one("owner_id=eq." + enc(u.id));
        if (latest?.marker===m.marker && latest.discount_id===result.id && ownedDiscount(result, latest)) {
            if (latest.active) return latest;
            m=latest;
        } else {
            if (m.discount_id) fail(409,"This discount needs review. Please contact BCC.");
            await db("bcc_members?marker=eq." + m.marker + "&discount_id=is.null&active=eq.false", "DELETE");
            fail(409, "That code is already in use. Choose another.");
        }
    }
    if (!result && !m.discount_id) result = (await sq(path, discountFor(m, new Date().toISOString(),true))).discount;
    if (!ownedDiscount(result, m)) throw Error("Could not verify the created discount");
    if (!m.discount_id) {
        [m] = await db("bcc_members?marker=eq." + m.marker, "PATCH", {discount_id:result.id});
    }
    if (result.name !== checkoutName(m.code)) {
        result = (await sq(path + "/" + enc(m.discount_id),discountFor(m,result.validFrom),"PUT")).discount;
    }
    if (!ownedDiscount(result,m) || result.name!==checkoutName(m.code)) throw Error("Checkout label was not verified");
    return (await db("bcc_members?marker=eq." + m.marker, "PATCH", {
        active: true,
        discount_id: result.id
    }))[0];
}
Deno.serve(async (req)=>{
    const json = (v, n = 200)=>Response.json(v, {
            status: n,
            headers: cors
        });
    if (req.method === "OPTIONS") return new Response(null, {
        headers: cors
    });
    if (req.method !== "POST") return json({
        error: "POST required."
    }, 405);
    try {
        if (req.headers.has("Origin") && req.headers.get("Origin") !== origin) fail(403, "Use the BCC referral page.");
        const body = await req.json();
        if (body.action === "refresh") {
            const token = req.headers.get("Authorization")?.replace(/^Bearer /, "") || "";
            if (!/^[a-f0-9]{64}$/.test(token) || !await db("rpc/bcc_check_scheduler", "POST", {
                p_token: token
            })) fail(401, "Unauthorized.");
            return json(await refresh());
        }
        if (body.action === "invite") return json(await card(await legacy(String(body.key || ""))));
        const u = await user(req);
        if (body.action === "ownerDashboard") {
            if (!await isDashboardOwner(u.id)) fail(403, "This dashboard is private.");
            const season = period(Date.now()).quarter;
            const [roster, snapshots] = await Promise.all([members(), db("bcc_snapshots?select=cards&period=eq." + enc(season))]);
            return json(ownerReport(roster,snapshots[0]?.cards,Date.now()));
        }
        if (body.action === "status") {
            const m = await one("owner_id=eq." + enc(u.id));
            const status = m?.active ? await card(m) : {
                choose: true,
                pending: m?.code || null
            };
            return json({...status, ownerAccess:await isDashboardOwner(u.id)});
        }
        if (body.action === "issue") {
            // Older signup pages send the complete code. The current form sends just the name.
            const wanted = body.codeStem === undefined ? body.code :
                (typeof body.codeStem === "string" ? body.codeStem.trim() + "10" : "");
            return json(await card(await choose(u, wanted)));
        }
        if (body.action === "claim") {
            const m = await legacy(String(body.key || ""));
            if (m.owner_id && m.owner_id !== u.id) fail(409, "This invite has already been linked.");
            const rows = await db("bcc_members?marker=eq." + m.marker + "&or=(owner_id.is.null,owner_id.eq." + enc(u.id) + ")", "PATCH", {
                owner_id: u.id,
                owner_email: norm(u.email)
            });
            if (!rows.length) fail(409, "Invite already linked.");
            return json(await card(rows[0]));
        }
        fail(400, "Unknown request.");
    } catch (e) {
        if (e instanceof Problem) return json({
            error: e.message
        }, e.status);
        console.error("Referral request failed", e instanceof Error ? e.name : "Error");
        return json({
            error: "The referral service could not finish. Please try again."
        }, 503);
    }
});
