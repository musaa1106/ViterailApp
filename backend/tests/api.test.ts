import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { prisma } from "../src/db";
import { subscribeRoute } from "../src/services/events";

const app = createApp();
const api = () => request(app);

async function login(email: string) {
  const res = await api().post("/api/auth/login").send({ email, password: "viterail123" });
  expect(res.status).toBe(200);
  return res.body.token as string;
}
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

let member: string; // Rani
let mod: string; // Musa
let admin: string;
let kaliurangId: string;

beforeAll(async () => {
  [member, mod, admin] = await Promise.all([login("rani@example.com"), login("musa@example.com"), login("admin@example.com")]);
  kaliurangId = (await prisma.route.findUniqueOrThrow({ where: { slug: "kaliurang-forest-climb" } })).id;
});
afterAll(() => prisma.$disconnect());

describe("auth", () => {
  it("registers, logs in and returns the profile", async () => {
    const reg = await api().post("/api/auth/register").send({ name: "Test Rider", email: "Test@Example.com", password: "supersecret" });
    expect(reg.status).toBe(201);
    expect(reg.body.user).toMatchObject({ email: "test@example.com", role: "MEMBER", handle: "test_rider" });
    const meRes = await api().get("/api/auth/me").set(auth(reg.body.token));
    expect(meRes.body.user.name).toBe("Test Rider");
  });

  it("rejects duplicate emails, bad passwords and missing tokens", async () => {
    expect((await api().post("/api/auth/register").send({ name: "X Y", email: "rani@example.com", password: "12345678" })).status).toBe(409);
    expect((await api().post("/api/auth/login").send({ email: "rani@example.com", password: "nope" })).status).toBe(401);
    expect((await api().get("/api/me")).status).toBe(401);
  });

  it("resets a password with a reset token", async () => {
    const forgot = await api().post("/api/auth/forgot-password").send({ email: "test@example.com" });
    expect(forgot.body.devToken).toBeTruthy();
    const reset = await api().post("/api/auth/reset-password").send({ token: forgot.body.devToken, password: "newpassword1" });
    expect(reset.status).toBe(200);
    expect((await api().post("/api/auth/login").send({ email: "test@example.com", password: "newpassword1" })).status).toBe(200);
    // Token is single-use
    expect((await api().post("/api/auth/reset-password").send({ token: forgot.body.devToken, password: "another123" })).status).toBe(400);
  });
});

describe("explore & route detail", () => {
  it("filters routes like the Explore filter panel", async () => {
    const res = await api().get("/api/routes").query({ activity: "ROAD_CYCLING", minKm: 20, maxKm: 40, elevation: "FLAT", surface: "ASPHALT", traffic: "LOW" });
    expect(res.status).toBe(200);
    expect(res.body.items.map((r: { name: string }) => r.name)).toEqual(["Ring Road Utara Bike Lane"]);
    expect(res.body.total).toBe(1);
  });

  it("only lists approved routes and supports search + nearest sort", async () => {
    const all = await api().get("/api/routes").query({ limit: 100 });
    expect(all.body.items.every((r: { name: string }) => !r.name.includes("Selokan"))).toBe(true);
    const near = await api().get("/api/routes").query({ sort: "nearest", lat: -7.783, lng: 110.367 });
    expect(near.body.items[0].distanceFromYouKm).toBeLessThan(1);
    const q = await api().get("/api/routes").query({ q: "Kaliurang" });
    expect(q.body.items[0].slug).toBe("kaliurang-forest-climb");
  });

  it("returns full route detail", async () => {
    const res = await api().get("/api/routes/kaliurang-forest-climb").set(auth(member));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: "Kaliurang Forest Climb", rating: 4.7, saved: true, maxElevationM: 1012 });
    expect(res.body.elevationProfile.length).toBeGreaterThan(10);
    expect(res.body.surfaceBreakdown).toEqual({ GRAVEL: 55, ASPHALT: 30, DIRT: 15 });
    expect(res.body.conditions.some((c: { title: string }) => c.title === "Slippery gravel after rain")).toBe(true);
    expect(res.body.bestTime.sunrise).toMatch(/^\d\d:\d\d$/);
    expect(res.body.lightingWarning).toContain("poorly lit");
  });

  it("hides pending routes from the public but not from their author", async () => {
    expect((await api().get("/api/routes/selokan-mataram-riverside-run")).status).toBe(404);
    expect((await api().get("/api/routes/selokan-mataram-riverside-run").set(auth(mod))).status).toBe(200);
  });

  it("saves, reviews and comments", async () => {
    const r = await prisma.route.findUniqueOrThrow({ where: { slug: "kotagede-heritage-run" } });
    expect((await api().post(`/api/routes/${r.id}/save`).set(auth(member))).body.saved).toBe(true);
    const saved = await api().get("/api/me/saved").set(auth(member));
    expect(saved.body.items.some((x: { id: string }) => x.id === r.id)).toBe(true);
    const review = await api().post(`/api/routes/${r.id}/reviews`).set(auth(member)).send({ rating: 5, body: "Lovely at dawn" });
    expect(review.status).toBe(201);
    const comment = await api().post(`/api/routes/${r.id}/comments`).set(auth(member)).send({ body: "Lanes are dry today" });
    expect(comment.status).toBe(201);
    expect((await api().post(`/api/routes/${r.id}/reviews`).set(auth(member)).send({ rating: 9 })).status).toBe(400);
  });

  it("gives turn-by-turn directions with off-route settings", async () => {
    const res = await api().get(`/api/routes/${kaliurangId}/directions`).set(auth(member));
    expect(res.body.steps).toHaveLength(7);
    expect(res.body.steps[3].instruction).toBe("Turn right onto Jl. Boyong");
    expect(res.body.offRouteAlert).toEqual({ enabled: true, distanceM: 50, seconds: 30 });
  });
});

describe("condition reports", () => {
  it("auto-publishes a hazard banner after 4 confirmations and alerts savers", async () => {
    const report = await api()
      .post(`/api/routes/${kaliurangId}/conditions`)
      .set(auth(member))
      .send({ type: "OTHER", severity: "MEDIUM", title: "Fallen tree at km 6", kmStart: 6 });
    expect(report.status).toBe(201);
    expect(report.body.bannerLive).toBe(false);

    const others = ["dewi@example.com", "hafiz@example.com", "budi@example.com"];
    let last;
    for (const email of others) last = await api().post(`/api/conditions/${report.body.id}/confirm`).set(auth(await login(email)));
    expect(last!.body).toEqual({ confirmations: 4, bannerLive: true });
    const log = await prisma.moderationLog.findFirst({ where: { action: "AUTO_BANNER", targetId: report.body.id } });
    expect(log).toBeTruthy();
    // Musa saved Kaliurang, so he gets a hazard notification
    const notes = await api().get("/api/me/notifications").set(auth(mod));
    expect(notes.body.items.some((n: { title: string }) => n.title === "Fallen tree at km 6")).toBe(true);
  });
});

describe("contribute → moderate", () => {
  const gpx = `<?xml version="1.0"?><gpx><trk><name>Morning Selokan</name><trkseg>
    <trkpt lat="-7.7581" lon="110.3818"><ele>175</ele><time>2026-11-09T05:42:00Z</time></trkpt>
    <trkpt lat="-7.7620" lon="110.3810"><ele>174</ele><time>2026-11-09T05:45:00Z</time></trkpt>
    <trkpt lat="-7.7652" lon="110.3802"><ele>172</ele><time>2026-11-09T05:48:00Z</time></trkpt>
    <trkpt lat="-7.7660" lon="110.3900"><ele>178</ele><time>2026-11-09T05:55:00Z</time></trkpt>
    <trkpt lat="-7.7666" lon="110.4105"><ele>160</ele><time>2026-11-09T06:10:00Z</time></trkpt>
  </trkseg></trk></gpx>`;
  let routeId: string;

  it("imports a GPX file, adjusts the path and submits for review", async () => {
    const imp = await api()
      .post("/api/contributions/imports")
      .set(auth(member))
      .field("method", "GPX")
      .attach("file", Buffer.from(gpx), "morning.gpx");
    expect(imp.status).toBe(201);
    expect(imp.body).toMatchObject({ method: "GPX", fileName: "Morning Selokan" });
    expect(imp.body.distanceKm).toBeGreaterThan(3);
    expect(imp.body.elevationGainM).toBeGreaterThan(0);

    const adjusted = await api()
      .put(`/api/contributions/imports/${imp.body.id}/path`)
      .set(auth(member))
      .send({ path: [[-7.7581, 110.3818], [-7.7652, 110.3802], [-7.7666, 110.4105]] });
    expect(adjusted.status).toBe(200);

    const sub = await api()
      .post(`/api/contributions/imports/${imp.body.id}/submit`)
      .set(auth(member))
      .send({ name: "Selokan Sunrise Run", description: "Flat canal-side run, best at sunrise.", activityType: "RUNNING", surface: "ASPHALT", area: "Selokan Mataram", regency: "Sleman" });
    expect(sub.status).toBe(201);
    expect(sub.body.route.status).toBe("PENDING");
    expect(sub.body.route.hideEndpoints).toBe(true);
    routeId = sub.body.route.id;
    expect((await api().post(`/api/contributions/imports/${imp.body.id}/submit`).set(auth(member)).send({})).status).toBe(409);
  });

  it("keeps members out of the moderator API", async () => {
    expect((await api().get("/api/mod/queue").set(auth(member))).status).toBe(403);
    expect((await api().post(`/api/mod/routes/${routeId}/approve`).set(auth(member))).status).toBe(403);
  });

  it("rejects with a reason, shows it in My Contributions, and accepts a resubmission", async () => {
    const queue = await api().get("/api/mod/queue").query({ kind: "ROUTE" }).set(auth(mod));
    expect(queue.body.items.some((i: { id: string }) => i.id === routeId)).toBe(true);

    expect((await api().post(`/api/mod/routes/${routeId}/reject`).set(auth(mod)).send({ reason: "short" })).status).toBe(400);
    const rej = await api().post(`/api/mod/routes/${routeId}/reject`).set(auth(mod)).send({ reason: "Path cuts through the UGM campus — please follow the canal road." });
    expect(rej.body.status).toBe("REJECTED");

    const mine = await api().get("/api/me/contributions").set(auth(member));
    const item = mine.body.items.find((i: { id: string }) => i.id === routeId);
    expect(item.moderatorNote).toContain("canal road");
    expect(mine.body.counts.rejected).toBeGreaterThanOrEqual(1);

    const resub = await api().put(`/api/contributions/${routeId}`).set(auth(member)).send({ description: "Now follows the canal road." });
    expect(resub.body.status).toBe("PENDING");
  });

  it("approves and publishes the route, notifying the contributor", async () => {
    const ok = await api().post(`/api/mod/routes/${routeId}/approve`).set(auth(mod)).send({});
    expect(ok.body.status).toBe("APPROVED");
    expect((await api().get(`/api/routes/${routeId}`)).status).toBe(200);
    const notes = await api().get("/api/me/notifications").set(auth(member));
    expect(notes.body.items[0]).toMatchObject({ type: "ROUTE_APPROVED" });
  });

  it("accepts a drawn route", async () => {
    const res = await api()
      .post("/api/contributions/imports")
      .set(auth(member))
      .send({ method: "DRAWN", path: [[-7.8286, 110.3998], [-7.825, 110.405], [-7.83, 110.408]] });
    expect(res.status).toBe(201);
    expect(res.body.distanceKm).toBeGreaterThan(0.5);
  });

  it("only accepts GPX and drawn routes", async () => {
    const png = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex");
    const shot = await api()
      .post("/api/contributions/imports")
      .set(auth(member))
      .field("method", "SCREENSHOT")
      .attach("file", png, { filename: "run.png", contentType: "image/png" });
    expect(shot.status).toBe(400);
    const imageAsGpx = await api().post("/api/contributions/imports").set(auth(member)).field("method", "GPX").attach("file", png, { filename: "run.png", contentType: "image/png" });
    expect(imageAsGpx.status).toBe(400);
  });
});

describe("live sessions", () => {
  it("tracks progress, raises the off-route alert after 30 s, and finishes with a summary", async () => {
    const route = await prisma.route.findUniqueOrThrow({ where: { slug: "jalur-sawah-sleman-loop" } });
    const path = route.path as unknown as [number, number, number][];
    const start = await api().post("/api/sessions").set(auth(member)).send({ routeId: route.id });
    expect(start.status).toBe(201);
    const id = start.body.id;
    expect((await api().post("/api/sessions").set(auth(member)).send({ routeId: route.id })).status).toBe(409);

    // Ride along the first half of the route, 5 s per vertex
    const t0 = Date.now();
    const half = path.slice(0, Math.floor(path.length / 2));
    const onRoute = await api()
      .post(`/api/sessions/${id}/points`)
      .set(auth(member))
      .send({ points: half.map((p, i) => ({ lat: p[0], lng: p[1], ele: p[2], t: t0 + i * 5000 })) });
    expect(onRoute.status).toBe(200);
    expect(onRoute.body.navigation.progressPct).toBeGreaterThan(30);
    expect(onRoute.body.navigation.offRoute.active).toBe(false);
    expect(onRoute.body.distanceKm).toBeGreaterThan(1.5);

    // Wander ~100 m off the route for 35 s
    const last = half.at(-1)!;
    const tOff = t0 + half.length * 5000;
    const off = await api()
      .post(`/api/sessions/${id}/points`)
      .set(auth(member))
      .send({ points: [0, 10, 20, 35].map((s) => ({ lat: last[0] + 0.0009, lng: last[1] + 0.0009, t: tOff + s * 1000 })) });
    expect(off.body.navigation.offRoute.active).toBe(true);
    expect(off.body.navigation.offRoute.distanceM).toBeGreaterThan(50);
    expect(off.body.navigation.offRoute.message).toContain("from the route");

    // Rejoin clears the alert
    const back = await api()
      .post(`/api/sessions/${id}/points`)
      .set(auth(member))
      .send({ points: [{ lat: last[0], lng: last[1], t: tOff + 60_000 }] });
    expect(back.body.navigation.offRoute.active).toBe(false);

    const paused = await api().post(`/api/sessions/${id}/pause`).set(auth(member));
    expect(paused.body.status).toBe("PAUSED");
    expect(paused.body.remainingKm).toBeGreaterThan(0);
    expect((await api().post(`/api/sessions/${id}/points`).set(auth(member)).send({ points: [{ lat: 0, lng: 0, t: Date.now() }] })).status).toBe(409);
    expect((await api().post(`/api/sessions/${id}/resume`).set(auth(member))).body.status).toBe("ACTIVE");

    const done = await api().post(`/api/sessions/${id}/finish`).set(auth(member));
    expect(done.status).toBe(200);
    expect(done.body.status).toBe("COMPLETED");
    expect(done.body.summary.headline).toBeTruthy();
    expect(done.body.summary.paceConsistency).toMatch(/Pace consistency: \d+%/);
    expect(done.body.offRouteEvents).toBe(1);

    const history = await api().get("/api/sessions").set(auth(member));
    expect(history.body.items[0].id).toBe(id);
    expect(history.body.items[0].track).toBeUndefined();
  });
});

describe("community & messages", () => {
  it("lists channels and creates threads and replies", async () => {
    const ch = await api().get("/api/channels");
    expect(ch.body.items.map((c: { slug: string }) => c.slug)).toContain("safety-alerts");
    const t = await api().post("/api/channels/gear-talk/threads").set(auth(member)).send({ title: "Lights for night runs?", body: "Recommendations?", affects: "RUNNERS" });
    expect(t.status).toBe(201);
    await api().post(`/api/threads/${t.body.id}/posts`).set(auth(mod)).send({ body: "Get one with 300+ lumens." });
    const full = await api().get(`/api/threads/${t.body.id}`);
    expect(full.body.thread.replyCount).toBe(1);
    expect(full.body.posts.items).toHaveLength(1);
  });

  it("RSVPs to a meetup, which joins its group chat", async () => {
    const meetups = await api().get("/api/meetups").set(auth(admin));
    const sunday = meetups.body.items.find((m: { title: string }) => m.title.includes("Parangtritis"));
    expect(sunday.going).toBe(false);
    const rsvp = await api().post(`/api/meetups/${sunday.id}/rsvp`).set(auth(admin));
    expect(rsvp.body.going).toBe(true);
    const convos = await api().get("/api/conversations").set(auth(admin));
    expect(convos.body.items.some((c: { name: string }) => c.name === "Sunday Parangtritis Ride")).toBe(true);
  });

  it("opens a DM idempotently and tracks unread counts", async () => {
    const dewi = await prisma.user.findUniqueOrThrow({ where: { email: "dewi@example.com" } });
    const a = await api().post("/api/conversations").set(auth(member)).send({ type: "DIRECT", userId: dewi.id });
    const b = await api().post("/api/conversations").set(auth(member)).send({ type: "DIRECT", userId: dewi.id });
    expect(a.body.id).toBe(b.body.id);
    await api().post(`/api/conversations/${a.body.id}/messages`).set(auth(member)).send({ body: "Sunday ride?" });

    const dewiTok = await login("dewi@example.com");
    const list = await api().get("/api/conversations").set(auth(dewiTok));
    const convo = list.body.items.find((c: { id: string }) => c.id === a.body.id);
    expect(convo.unread).toBe(1);
    expect(convo.name).toBe("Rani Sulistyo");
    await api().post(`/api/conversations/${a.body.id}/read`).set(auth(dewiTok));
    const after = await api().get("/api/conversations").set(auth(dewiTok));
    expect(after.body.items.find((c: { id: string }) => c.id === a.body.id).unread).toBe(0);
    // Non-members can't read it
    expect((await api().get(`/api/conversations/${a.body.id}/messages`).set(auth(mod))).status).toBe(404);
  });
});

describe("moderation", () => {
  it("resolves a harassment report by removing the message", async () => {
    const queue = await api().get("/api/mod/queue").query({ kind: "REPORT" }).set(auth(mod));
    const harassment = queue.body.items.find((i: { subtitle: string }) => i.subtitle.startsWith("Harassment"));
    expect(harassment.priority).toBe("HIGH");
    const res = await api().post(`/api/mod/reports/${harassment.id}/resolve`).set(auth(mod)).send({ action: "REMOVE_CONTENT" });
    expect(res.body.resolved).toBe(3);
    const msg = await prisma.message.findUniqueOrThrow({ where: { id: harassment.targetId } });
    expect(msg.removedAt).not.toBeNull();
  });

  it("only lets admins approve suspensions; suspended users can't log in", async () => {
    const esc = await prisma.escalation.findFirstOrThrow({ where: { status: "PENDING" } });
    expect((await api().post(`/api/admin/escalations/${esc.id}/decide`).set(auth(mod)).send({ approve: true })).status).toBe(403);
    const ok = await api().post(`/api/admin/escalations/${esc.id}/decide`).set(auth(admin)).send({ approve: true });
    expect(ok.body.status).toBe("APPROVED");
    const blocked = await api().post("/api/auth/login").send({ email: "nightowl@example.com", password: "viterail123" });
    expect(blocked.status).toBe(401);
  });

  it("builds the moderator dashboard", async () => {
    const res = await api().get("/api/mod/dashboard").set(auth(mod));
    expect(res.status).toBe(200);
    expect(res.body.cards.pendingRoutes.count).toBeGreaterThanOrEqual(2);
    expect(res.body.communityHealth.score).toBeGreaterThan(30);
    expect(res.body.communityHealth.reportsVsResolved).toHaveLength(7);
    expect(res.body.activityLog.length).toBeGreaterThan(0);
    expect(res.body.team.length).toBe(3);
  });
});

describe("home & landing", () => {
  it("returns the signed-in home for a moderator with duty info", async () => {
    const res = await api().get("/api/home").set(auth(mod));
    expect(res.body.greeting.firstName).toBe("Musa");
    expect(res.body.moderation.onDuty).toBe(true);
    expect(res.body.week.days).toHaveLength(7);
    expect(res.body.savedRouteAlerts.length).toBeGreaterThan(0);
  });

  it("returns no moderation block for members, and public landing stats", async () => {
    expect((await api().get("/api/home").set(auth(member))).body.moderation).toBeNull();
    const landing = await api().get("/api/landing");
    expect(landing.body.stats.regencies).toBe(5);
    expect(landing.body.popular[0].previewPath.length).toBeGreaterThan(1);
  });
});

describe("points of interest, review photos, groups and live discussion", () => {
  const png = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex");

  it("lets a signed-in rider drop a POI near the route, which shows on the route with its km", async () => {
    const route = await prisma.route.findUniqueOrThrow({ where: { id: kaliurangId } });
    const [lat, lng] = (route.path as unknown as [number, number][])[3];
    const body = { type: "WATER", name: "Mosque tap", lat: lat + 0.0002, lng };
    expect((await api().post(`/api/routes/${kaliurangId}/pois`).send(body)).status).toBe(401);
    expect((await api().post(`/api/routes/${kaliurangId}/pois`).set(auth(member)).send({ ...body, lat: lat + 0.5 })).status).toBe(400);
    const res = await api().post(`/api/routes/${kaliurangId}/pois`).set(auth(member)).send(body);
    expect(res.status).toBe(201);
    expect(res.body.kmMark).toBeGreaterThanOrEqual(0);

    const photo = await api().post(`/api/routes/${kaliurangId}/photos`).set(auth(member)).field("poiId", res.body.id).attach("photos", png, { filename: "tap.png", contentType: "image/png" });
    expect(photo.status).toBe(201);
    const detail = await api().get(`/api/routes/${kaliurangId}`).set(auth(member));
    const poi = detail.body.pois.find((p: { id: string }) => p.id === res.body.id);
    expect(poi).toMatchObject({ name: "Mosque tap", addedBy: { handle: expect.any(String) } });
    expect(poi.photos).toHaveLength(1); // the uploader sees their own photo awaiting approval…
    const anon = await api().get(`/api/routes/${kaliurangId}`);
    expect(anon.body.pois.find((p: { id: string }) => p.id === res.body.id).photos).toHaveLength(0); // …nobody else does yet

    const mine = await api().get("/api/me/contributions").set(auth(member));
    expect(mine.body.pois.some((p: { id: string }) => p.id === res.body.id)).toBe(true);
    expect(mine.body.photos.some((p: { poi: { id: string } | null }) => p.poi?.id === res.body.id)).toBe(true);
  });

  it("attaches photos to your own review, edits it in place and shows it as myReview", async () => {
    const review = await api().post(`/api/routes/${kaliurangId}/reviews`).set(auth(member)).send({ rating: 4, body: "Steep but shady" });
    const again = await api().post(`/api/routes/${kaliurangId}/reviews`).set(auth(member)).send({ rating: 3, body: "Steep, shady, busy on Sundays" });
    expect(again.body.id).toBe(review.body.id); // edited, not duplicated
    const up = await api().post(`/api/routes/${kaliurangId}/photos`).set(auth(member)).field("reviewId", review.body.id).attach("photos", png, { filename: "climb.png", contentType: "image/png" });
    expect(up.status).toBe(201);
    // Can't attach photos to someone else's review
    const other = await api().post(`/api/routes/${kaliurangId}/photos`).set(auth(mod)).field("reviewId", review.body.id).attach("photos", png, { filename: "x.png", contentType: "image/png" });
    expect(other.status).toBe(404);
    const detail = await api().get(`/api/routes/${kaliurangId}`).set(auth(member));
    expect(detail.body.myReview).toMatchObject({ id: review.body.id, rating: 3 });
    expect(detail.body.myReview.photos).toHaveLength(1);
  });

  it("creates a group chat and notifies the riders who were added", async () => {
    const dewi = await prisma.user.findUniqueOrThrow({ where: { email: "dewi@example.com" } });
    const res = await api().post("/api/conversations").set(auth(member)).send({ type: "GROUP", name: "Sunday Kaliurang climb", memberIds: [dewi.id] });
    expect(res.status).toBe(201);
    const dewiTok = await login("dewi@example.com");
    const notes = await api().get("/api/me/notifications").set(auth(dewiTok));
    expect(notes.body.items[0]).toMatchObject({ type: "GROUP_INVITE", link: `/messages/${res.body.id}` });
    const inbox = await api().get("/api/conversations").set(auth(dewiTok));
    expect(inbox.body.items.some((c: { id: string }) => c.id === res.body.id)).toBe(true);
  });

  it("streams new discussion messages to everyone viewing the route, oldest first in the detail", async () => {
    const seen: unknown[] = [];
    const stop = subscribeRoute(kaliurangId, (e) => seen.push(e));
    await api().post(`/api/routes/${kaliurangId}/comments`).set(auth(member)).send({ body: "First" });
    await api().post(`/api/routes/${kaliurangId}/comments`).set(auth(mod)).send({ body: "Second" });
    stop();
    expect(seen).toHaveLength(2);
    expect(seen[0]).toMatchObject({ type: "comment", comment: { body: "First" } });
    const bodies = (await api().get(`/api/routes/${kaliurangId}`)).body.comments.map((c: { body: string }) => c.body);
    expect(bodies.slice(-2)).toEqual(["First", "Second"]);
  });

  it("requires a description when submitting a route", async () => {
    const job = await api()
      .post("/api/contributions/imports")
      .set(auth(member))
      .send({ method: "DRAWN", path: [[-7.8286, 110.3998], [-7.825, 110.405], [-7.83, 110.408]] });
    const base = { name: "Kotagede loop", activityType: "RUNNING", surface: "ASPHALT", area: "Kotagede", regency: "Yogyakarta" };
    const bad = await api().post(`/api/contributions/imports/${job.body.id}/submit`).set(auth(member)).send(base);
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.fieldErrors.description).toBeTruthy();
    const ok = await api().post(`/api/contributions/imports/${job.body.id}/submit`).set(auth(member)).send({ ...base, description: "Quiet lanes past the silver workshops." });
    expect(ok.status).toBe(201);
  });
});
