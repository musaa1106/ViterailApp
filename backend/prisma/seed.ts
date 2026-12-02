/**
 * Demo data mirroring the Figma prototype (routes, people, community, moderation queue).
 * Run: npm run db:seed   (or npm run db:reset to wipe + reseed)
 *
 * Demo accounts (password for all: viterail123)
 *   member:    rani@example.com
 *   moderator: musa@example.com
 *   admin:     admin@example.com
 */
import bcrypt from "bcryptjs";
import { Prisma, PrismaClient, type ActivityType, type Surface } from "@prisma/client";
import { cumulativeM, haversineM, profileStats, type LatLng } from "../src/lib/geo";

const prisma = new PrismaClient();
const json = (v: unknown) => v as Prisma.InputJsonValue;
const NOW = Date.now();
const ago = (min: number) => new Date(NOW - min * 60_000);
const H = 60;
const D = 24 * H;

/** Densify waypoints into a path every ~40 m with a gentle wobble so it looks hand-ridden. */
function buildPath(waypoints: [number, number, number][], spacingM = 40): LatLng[] {
  const out: LatLng[] = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    const n = Math.max(1, Math.round(haversineM(a, b) / spacingM));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const wobble = Math.sin((i * 7 + k) / 6) * 0.00012;
      out.push([
        +(a[0] + (b[0] - a[0]) * t + wobble).toFixed(6),
        +(a[1] + (b[1] - a[1]) * t - wobble).toFixed(6),
        Math.round(a[2] + (b[2] - a[2]) * t),
      ]);
    }
  }
  const last = waypoints.at(-1)!;
  out.push([last[0], last[1], last[2]]);
  return out;
}

/** Fake GPS track along a path, with speed slowing on climbs. */
function trackAlong(path: LatLng[], start: Date, avgKmh: number) {
  const cum = cumulativeM(path);
  let t = start.getTime();
  return path.map((p, i) => {
    if (i > 0) {
      const d = cum[i] - cum[i - 1];
      const grade = ((p[2] ?? 0) - (path[i - 1][2] ?? 0)) / (d || 1);
      const speed = Math.max(4, avgKmh * (1 - grade * 4)) / 3.6;
      t += (d / speed) * 1000;
    }
    return { lat: p[0], lng: p[1], ele: p[2], t: Math.round(t) };
  });
}

async function main() {
  console.log("Clearing database…");
  // Delete in dependency order.
  await prisma.$transaction([
    prisma.notification.deleteMany(),
    prisma.moderationLog.deleteMany(),
    prisma.escalation.deleteMany(),
    prisma.moderatorShift.deleteMany(),
    prisma.contentReport.deleteMany(),
    prisma.message.deleteMany(),
    prisma.meetupAttendee.deleteMany(),
    prisma.meetup.deleteMany(),
    prisma.conversationMember.deleteMany(),
    prisma.conversation.deleteMany(),
    prisma.post.deleteMany(),
    prisma.thread.deleteMany(),
    prisma.channel.deleteMany(),
    prisma.activitySession.deleteMany(),
    prisma.routeImportJob.deleteMany(),
    prisma.conditionConfirmation.deleteMany(),
    prisma.conditionReport.deleteMany(),
    prisma.routeComment.deleteMany(),
    prisma.routeView.deleteMany(),
    prisma.savedRoute.deleteMany(),
    prisma.pointOfInterest.deleteMany(),
    prisma.review.deleteMany(),
    prisma.routePhoto.deleteMany(),
    prisma.route.deleteMany(),
    prisma.user.deleteMany(),
  ]);

  // ───────────── Users
  const passwordHash = await bcrypt.hash("viterail123", 10);
  const mk = (data: Omit<Prisma.UserCreateInput, "passwordHash">) => prisma.user.create({ data: { passwordHash, ...data } });
  const musa = await mk({
    email: "musa@example.com",
    name: "Musa Moeljawan",
    handle: "musa",
    role: "MODERATOR",
    regency: "Sleman",
    bio: "Runner & road cyclist",
    activities: "RUNNING,ROAD_CYCLING",
    createdAt: new Date("2025-03-10T08:00:00+07:00"),
  });
  const rani = await mk({ email: "rani@example.com", name: "Rani Sulistyo", handle: "rani_s", regency: "Sleman", activities: "GRAVEL_CYCLING,RUNNING" });
  const arif = await mk({ email: "arif@example.com", name: "Arif Wibowo", handle: "arif_w", regency: "Sleman", activities: "GRAVEL_CYCLING,MOUNTAIN_BIKING" });
  const dewi = await mk({ email: "dewi@example.com", name: "Dewi Anggraini", handle: "dewi_a", regency: "Yogyakarta", activities: "ROAD_CYCLING" });
  const hafiz = await mk({ email: "hafiz@example.com", name: "Hafiz Rahman", handle: "hafiz_r", regency: "Bantul", activities: "ROAD_CYCLING,MOUNTAIN_BIKING" });
  const budi = await mk({ email: "budi@example.com", name: "Budi Prasetyo", handle: "budi_p", regency: "Yogyakarta", activities: "ROAD_CYCLING" });
  const dimas = await mk({ email: "dimas@example.com", name: "Dimas Aditya", handle: "dimas_a", role: "MODERATOR", regency: "Bantul" });
  const sari = await mk({ email: "sari@example.com", name: "Sari Pertiwi", handle: "sari_p", role: "MODERATOR", regency: "Yogyakarta" });
  await mk({ email: "admin@example.com", name: "Viterail Admin", handle: "admin", role: "ADMIN" });
  const spammer = await mk({ email: "fastrider@example.com", name: "Fast Rider", handle: "fastrider99" });
  const nightowl = await mk({ email: "nightowl@example.com", name: "Night Owl", handle: "nightowl_jgj" });
  const extras = await Promise.all(
    ["Putri Lestari", "Agus Santoso", "Wulan Sari", "Yoga Pratama", "Intan Permata", "Bayu Nugroho"].map((name, i) =>
      mk({ email: `rider${i + 1}@example.com`, name, handle: name.toLowerCase().replace(" ", "_"), regency: ["Sleman", "Bantul", "Yogyakarta"][i % 3] }),
    ),
  );

  // ───────────── Routes
  type RouteSeed = {
    name: string;
    slug: string;
    activityType: ActivityType;
    area: string;
    regency: string;
    distanceKm: number;
    elevationGainM: number;
    surface: Surface;
    surfaceBreakdown?: Record<string, number>;
    trafficDensity?: "LOW" | "MEDIUM" | "HIGH";
    lighting?: "WELL_LIT" | "PARTLY_LIT" | "UNLIT";
    lightingNote?: string;
    description: string;
    waypoints: [number, number, number][];
    author: { id: string };
    status?: "APPROVED" | "PENDING" | "REJECTED";
    source?: "CURATED" | "GPX" | "DRAWN";
    viewCount?: number;
    estDurationMin?: number;
    directions?: { km: number; instruction: string; street?: string; maneuver: string }[];
    extra?: Partial<Prisma.RouteUncheckedCreateInput>;
    publishedAgoMin?: number;
  };

  const seeds: RouteSeed[] = [
    {
      name: "Kaliurang Forest Climb",
      slug: "kaliurang-forest-climb",
      activityType: "GRAVEL_CYCLING",
      area: "Kaliurang",
      regency: "Sleman",
      distanceKm: 18.5,
      elevationGainM: 640,
      surface: "GRAVEL",
      surfaceBreakdown: { GRAVEL: 55, ASPHALT: 30, DIRT: 15 },
      lighting: "UNLIT",
      lightingNote: "Riders flagged the forest section as poorly lit. Ride in daylight hours.",
      description:
        "A steady climb from Pakem up the slopes of Merapi to Kaliurang, finishing through shaded pine forest. Gravel on the upper section, quiet asphalt below.",
      waypoints: [
        [-7.6656, 110.4197, 410], [-7.655, 110.4205, 470], [-7.645, 110.421, 530], [-7.636, 110.4196, 590],
        [-7.628, 110.419, 650], [-7.6122, 110.4177, 760], [-7.606, 110.4205, 830], [-7.6, 110.423, 900],
        [-7.5967, 110.4258, 960], [-7.59, 110.431, 1012], [-7.5935, 110.4345, 980], [-7.6, 110.433, 940],
      ],
      author: arif,
      viewCount: 1840,
      estDurationMin: 110,
      directions: [
        { km: 0, instruction: "Start at Pasar Pakem, head north on Jl. Kaliurang", street: "Jl. Kaliurang", maneuver: "start" },
        { km: 2.1, instruction: "Keep right at the fork toward Hargobinangun", maneuver: "slight_right" },
        { km: 5.4, instruction: "Continue straight past the Pos Pendakian water stop", maneuver: "straight" },
        { km: 8.3, instruction: "Turn right onto Jl. Boyong", street: "Jl. Boyong", maneuver: "right" },
        { km: 9.1, instruction: "Keep left at the pine stand", maneuver: "slight_left" },
        { km: 12.4, instruction: "Gravel begins — upper forest section", maneuver: "straight" },
        { km: 18.5, instruction: "Arrive at Taman Wisata Kaliurang", maneuver: "arrive" },
      ],
      extra: { maxElevationM: 1012, maxGradePct: 14 },
      publishedAgoMin: 120 * D,
    },
    {
      name: "Ring Road Utara Bike Lane",
      slug: "ring-road-utara-bike-lane",
      activityType: "ROAD_CYCLING",
      area: "Ring Road Utara",
      regency: "Sleman",
      distanceKm: 24,
      elevationGainM: 85,
      surface: "ASPHALT",
      surfaceBreakdown: { ASPHALT: 100 },
      trafficDensity: "LOW",
      lighting: "WELL_LIT",
      description: "Flat, fast loop on the protected bike lane of the northern ring road, from Jombor east to Maguwoharjo and back.",
      waypoints: [[-7.7479, 110.3615, 165], [-7.7535, 110.3755, 160], [-7.7596, 110.3925, 150], [-7.7575, 110.4087, 140], [-7.7505, 110.4187, 135], [-7.7596, 110.3925, 150], [-7.7479, 110.3615, 165]],
      author: dewi,
      viewCount: 1320,
      estDurationMin: 62,
      publishedAgoMin: 200 * D,
    },
    {
      name: "Jalur Sawah Sleman Loop",
      slug: "jalur-sawah-sleman-loop",
      activityType: "RUNNING",
      area: "Ngaglik",
      regency: "Sleman",
      distanceKm: 6.2,
      elevationGainM: 28,
      surface: "MIXED",
      surfaceBreakdown: { ASPHALT: 45, GRAVEL: 35, DIRT: 20 },
      lighting: "UNLIT",
      description: "Easy loop on farm roads between rice fields north of the ring road. Best at sunrise with Merapi in view.",
      waypoints: [[-7.728, 110.392, 205], [-7.72, 110.398, 212], [-7.714, 110.392, 220], [-7.72, 110.386, 214], [-7.728, 110.392, 205]],
      author: rani,
      viewCount: 980,
      estDurationMin: 38,
      publishedAgoMin: 300 * D,
    },
    {
      name: "Prambanan Temple Loop",
      slug: "prambanan-temple-loop",
      activityType: "ROAD_CYCLING",
      area: "Prambanan",
      regency: "Sleman",
      distanceKm: 28.1,
      elevationGainM: 210,
      surface: "ASPHALT",
      surfaceBreakdown: { ASPHALT: 90, GRAVEL: 10 },
      trafficDensity: "MEDIUM",
      lighting: "PARTLY_LIT",
      description: "Heritage ride east to Prambanan and up to Ratu Boko, returning through Kalasan village roads.",
      waypoints: [[-7.7505, 110.4187, 135], [-7.752, 110.45, 150], [-7.752, 110.4915, 160], [-7.7705, 110.4894, 195], [-7.765, 110.465, 150], [-7.7505, 110.4187, 135]],
      author: hafiz,
      viewCount: 1510,
      estDurationMin: 80,
      publishedAgoMin: 150 * D,
    },
    {
      name: "Malioboro City Loop",
      slug: "malioboro-city-loop",
      activityType: "RUNNING",
      area: "Malioboro",
      regency: "Yogyakarta",
      distanceKm: 7.4,
      elevationGainM: 18,
      surface: "ASPHALT",
      surfaceBreakdown: { ASPHALT: 100 },
      trafficDensity: "HIGH",
      lighting: "WELL_LIT",
      description: "Classic city run from Tugu down Malioboro to Titik Nol and the Kraton, looping back via Jl. Mataram. Busy — go early or late.",
      waypoints: [[-7.7829, 110.3671, 118], [-7.7925, 110.3658, 112], [-7.8013, 110.3647, 108], [-7.8053, 110.3642, 106], [-7.8013, 110.3702, 108], [-7.7829, 110.3671, 118]],
      author: budi,
      viewCount: 1700,
      estDurationMin: 44,
      publishedAgoMin: 250 * D,
    },
    {
      name: "Imogiri Hill Repeats",
      slug: "imogiri-hill-repeats",
      activityType: "ROAD_CYCLING",
      area: "Imogiri",
      regency: "Bantul",
      distanceKm: 14.2,
      elevationGainM: 520,
      surface: "ASPHALT",
      surfaceBreakdown: { ASPHALT: 100 },
      lighting: "UNLIT",
      description: "Short, punchy climbs from Imogiri toward Mangunan. Great for intervals — three repeats of the main ramp.",
      waypoints: [[-7.9273, 110.3936, 60], [-7.933, 110.41, 210], [-7.9273, 110.3936, 60], [-7.933, 110.41, 210], [-7.9405, 110.4316, 380]],
      author: musa,
      viewCount: 41,
      estDurationMin: 58,
      publishedAgoMin: 5 * H,
    },
    {
      name: "Kalibiru Sunrise Climb",
      slug: "kalibiru-sunrise-climb",
      activityType: "MOUNTAIN_BIKING",
      area: "Kalibiru",
      regency: "Kulon Progo",
      distanceKm: 16.8,
      elevationGainM: 610,
      surface: "DIRT",
      surfaceBreakdown: { DIRT: 50, GRAVEL: 30, ASPHALT: 20 },
      lighting: "UNLIT",
      description: "From Waduk Sermo up to the Kalibiru viewpoint. Steep and technical near the top.",
      waypoints: [[-7.8236, 110.1218, 140], [-7.818, 110.125, 300], [-7.8125, 110.1286, 450], [-7.815, 110.135, 600], [-7.8236, 110.1218, 140]],
      author: hafiz,
      viewCount: 430,
      estDurationMin: 95,
      publishedAgoMin: 20 * D,
    },
    {
      name: "Wonosari Plateau Ride",
      slug: "wonosari-plateau-ride",
      activityType: "ROAD_CYCLING",
      area: "Wonosari",
      regency: "Gunungkidul",
      distanceKm: 42.5,
      elevationGainM: 380,
      surface: "ASPHALT",
      surfaceBreakdown: { ASPHALT: 95, GRAVEL: 5 },
      trafficDensity: "MEDIUM",
      lighting: "PARTLY_LIT",
      description: "Rolling karst plateau roads around Wonosari with long, quiet straights.",
      waypoints: [[-7.9655, 110.6013, 190], [-7.95, 110.63, 230], [-7.99, 110.66, 260], [-8.01, 110.62, 220], [-7.9655, 110.6013, 190]],
      author: dewi,
      viewCount: 610,
      estDurationMin: 120,
      publishedAgoMin: 9 * D,
    },
    {
      name: "Kotagede Heritage Run",
      slug: "kotagede-heritage-run",
      activityType: "RUNNING",
      area: "Kotagede",
      regency: "Yogyakarta",
      distanceKm: 5.1,
      elevationGainM: 12,
      surface: "ASPHALT",
      surfaceBreakdown: { ASPHALT: 85, DIRT: 15 },
      trafficDensity: "MEDIUM",
      lighting: "PARTLY_LIT",
      description: "Narrow lanes past silver workshops and the old Mataram mosque. Lovely before 06:30.",
      waypoints: [[-7.8286, 110.3998, 92], [-7.825, 110.405, 95], [-7.83, 110.408, 94], [-7.8286, 110.3998, 92]],
      author: rani,
      viewCount: 520,
      estDurationMin: 32,
      publishedAgoMin: 3 * D,
    },
    {
      name: "Parangtritis Coastal Ride",
      slug: "parangtritis-coastal-ride",
      activityType: "ROAD_CYCLING",
      area: "Parangtritis",
      regency: "Bantul",
      distanceKm: 38.5,
      elevationGainM: 120,
      surface: "ASPHALT",
      surfaceBreakdown: { ASPHALT: 100 },
      trafficDensity: "MEDIUM",
      lighting: "PARTLY_LIT",
      description: "From Tugu straight south along Jl. Parangtritis to the coast. The classic Sunday group ride.",
      waypoints: [[-7.7829, 110.3671, 118], [-7.8013, 110.3647, 108], [-7.86, 110.3596, 70], [-7.95, 110.34, 30], [-8.0257, 110.3326, 8]],
      author: budi,
      viewCount: 1150,
      estDurationMin: 105,
      publishedAgoMin: 400 * D,
    },
    // Pending — the review queue
    {
      name: "Selokan Mataram Riverside Run",
      slug: "selokan-mataram-riverside-run",
      activityType: "RUNNING",
      area: "Selokan Mataram",
      regency: "Sleman",
      distanceKm: 8.4,
      elevationGainM: 22,
      surface: "ASPHALT",
      lighting: "PARTLY_LIT",
      lightingNote: "Partly lit after 18:00",
      description:
        "Flat riverside run along the Selokan Mataram canal from Jl. Kaliurang to Seturan. Shaded until about 07:00 and quiet before 06:30. A few motorbikes on the stretch past UGM.",
      waypoints: [[-7.7581, 110.3818, 175], [-7.7652, 110.3802, 172], [-7.7666, 110.395, 168], [-7.7666, 110.4105, 160]],
      author: musa,
      status: "PENDING",
      source: "GPX",
      extra: {
        hideEndpoints: true,
        createdAt: ago(2 * H),
      },
    },
    {
      name: "Mangunan Pine Forest Descent",
      slug: "mangunan-pine-forest-descent",
      activityType: "MOUNTAIN_BIKING",
      area: "Mangunan",
      regency: "Bantul",
      distanceKm: 11.3,
      elevationGainM: 90,
      surface: "DIRT",
      description: "Flowy descent through the Mangunan pines down to Imogiri.",
      waypoints: [[-7.9405, 110.4316, 380], [-7.935, 110.415, 250], [-7.9273, 110.3936, 60]],
      author: hafiz,
      status: "PENDING",
      source: "GPX",
      extra: { createdAt: ago(2 * D) },
    },
    // Rejected
    {
      name: "Tepus Coastal Trail",
      slug: "tepus-coastal-trail",
      activityType: "TRAIL_RUNNING",
      area: "Tepus",
      regency: "Gunungkidul",
      distanceKm: 9.8,
      elevationGainM: 260,
      surface: "DIRT",
      description: "Cliff-top trail along the southern coast.",
      waypoints: [[-8.1167, 110.6333, 40], [-8.12, 110.65, 120], [-8.13, 110.66, 60]],
      author: musa,
      status: "REJECTED",
      source: "DRAWN",
      extra: {
        rejectionReason: "Part of the path crosses private farmland near Tepus. Please reroute via the village road and resubmit.",
        reviewedById: dimas.id,
        reviewedAt: ago(4 * D),
        createdAt: ago(6 * D),
      },
    },
    {
      name: "Gunungkidul Cliff Trail",
      slug: "gunungkidul-cliff-trail",
      activityType: "TRAIL_RUNNING",
      area: "Tepus",
      regency: "Gunungkidul",
      distanceKm: 12.1,
      elevationGainM: 310,
      surface: "DIRT",
      description: "Coastal cliff trail.",
      waypoints: [[-8.1167, 110.6333, 40], [-8.125, 110.67, 110]],
      author: extras[1],
      status: "REJECTED",
      source: "GPX",
      extra: { rejectionReason: "Crosses private farmland.", reviewedById: musa.id, reviewedAt: ago(2 * H + 45), createdAt: ago(1 * D) },
    },
  ];

  const routes: Record<string, Awaited<ReturnType<typeof prisma.route.create>>> = {};
  for (const s of seeds) {
    const path = buildPath(s.waypoints);
    const stats = profileStats(path);
    routes[s.slug] = await prisma.route.create({
      data: {
        name: s.name,
        slug: s.slug,
        description: s.description,
        activityType: s.activityType,
        area: s.area,
        regency: s.regency,
        distanceKm: s.distanceKm,
        elevationGainM: s.elevationGainM,
        maxElevationM: stats.maxElevationM,
        maxGradePct: stats.maxGradePct,
        surface: s.surface,
        surfaceBreakdown: s.surfaceBreakdown ? json(s.surfaceBreakdown) : undefined,
        trafficDensity: s.trafficDensity ?? "LOW",
        lighting: s.lighting ?? "PARTLY_LIT",
        lightingNote: s.lightingNote,
        path: json(path),
        directions: s.directions ? json(s.directions) : undefined,
        estDurationMin: s.estDurationMin,
        status: s.status ?? "APPROVED",
        source: s.source ?? "CURATED",
        viewCount: s.viewCount ?? 0,
        authorId: s.author.id,
        publishedAt: (s.status ?? "APPROVED") === "APPROVED" ? ago(s.publishedAgoMin ?? 30 * D) : null,
        ...(s.extra as object),
      },
    });
  }
  const kal = routes["kaliurang-forest-climb"];
  const mal = routes["malioboro-city-loop"];

  // POIs ("Points of interest · Show all 6")
  await prisma.pointOfInterest.createMany({
    data: [
      { routeId: kal.id, type: "WATER", name: "Pos Pendakian water refill", lat: -7.645, lng: 110.421, kmMark: 5.4 },
      { routeId: kal.id, type: "WARUNG", name: "Warung Bu Sri", lat: -7.6122, lng: 110.4177, kmMark: 8.3, notes: "Great es teh. Open again after the holiday." },
      { routeId: kal.id, type: "REPAIR", name: "Bengkel Sepeda Pakem", lat: -7.6656, lng: 110.4197, kmMark: 0.2 },
      { routeId: kal.id, type: "VIEWPOINT", name: "Merapi viewpoint", lat: -7.59, lng: 110.431, kmMark: 15.8 },
      { routeId: kal.id, type: "TOILET", name: "Public toilets, Taman Wisata", lat: -7.5967, lng: 110.4258, kmMark: 14.1 },
      { routeId: kal.id, type: "PARKING", name: "Parking at Pasar Pakem", lat: -7.6656, lng: 110.4197, kmMark: 0 },
      { routeId: mal.id, type: "WARUNG", name: "Angkringan Tugu", lat: -7.7829, lng: 110.3671, kmMark: 0 },
      { routeId: mal.id, type: "WATER", name: "Titik Nol refill station", lat: -7.8013, lng: 110.3647, kmMark: 2.2 },
    ],
  });

  // Reviews
  const reviewers = [dewi, hafiz, rani, budi, ...extras];
  const kalReviews = [
    [dewi, 5, "Tough but beautiful. The pine section is shaded and cool before 07:00. Gravel gets loose after km 12, so lower your tyre pressure.", 2 * D],
    [hafiz, 5, "Great training climb for Merapi events. Water refill at Pos Pendakian was working; Warung Bu Sri does a great es teh.", 7 * D],
    [rani, 4, "Lovely climb, but the top is really dark after 17:30.", 12 * D],
    [budi, 5, "My favourite Sunday climb.", 20 * D],
    [extras[0], 5, "", 25 * D],
    [extras[2], 4, "Busy with motorbikes on weekends.", 30 * D],
  ] as const;
  for (const [u, rating, body, a] of kalReviews) {
    await prisma.review.create({ data: { routeId: kal.id, userId: u.id, rating, body, createdAt: ago(a) } });
  }
  for (const [slug, base] of [["ring-road-utara-bike-lane", 4.5], ["jalur-sawah-sleman-loop", 4.6], ["prambanan-temple-loop", 4.4], ["malioboro-city-loop", 4.2], ["parangtritis-coastal-ride", 4.7], ["kalibiru-sunrise-climb", 4.8], ["wonosari-plateau-ride", 4.3], ["kotagede-heritage-run", 4.5]] as const) {
    for (let i = 0; i < 4; i++) {
      const rating = Math.max(1, Math.min(5, Math.round(base + (i % 2 ? 0.5 : -0.4))));
      await prisma.review.create({ data: { routeId: routes[slug].id, userId: reviewers[i + 1].id, rating, createdAt: ago((i + 1) * 3 * D) } });
    }
  }
  // Spam review on Prambanan (reported twice)
  const spamReview = await prisma.review.create({
    data: { routeId: routes["prambanan-temple-loop"].id, userId: spammer.id, rating: 5, body: "BEST BIKE RENTAL!!! DM for promo 0812-xxxx", createdAt: ago(1 * D + 2 * H) },
  });

  // Photos
  await prisma.routePhoto.createMany({
    data: [
      { routeId: kal.id, uploaderId: dewi.id, url: "/uploads/demo/kaliurang-pines.jpg", status: "APPROVED", caption: "Pine section at 06:40" },
      { routeId: kal.id, uploaderId: hafiz.id, url: "/uploads/demo/kaliurang-gravel.jpg", status: "APPROVED" },
      ...[1, 2, 3, 4].map((i) => ({ routeId: kal.id, uploaderId: arif.id, url: `/uploads/demo/kaliurang-arif-${i}.jpg`, status: "PENDING" as const, createdAt: ago(5 * H) })),
      ...[1, 2, 3].map((i) => ({ routeId: routes["selokan-mataram-riverside-run"].id, uploaderId: musa.id, url: `/uploads/demo/selokan-${i}.jpg`, status: "PENDING" as const, createdAt: ago(2 * H) })),
    ],
  });

  // Discussion
  await prisma.routeComment.createMany({
    data: [
      { routeId: kal.id, userId: rani.id, body: "Upper section still muddy, walked the bike for ~200 m near the pine stand.", createdAt: ago(1 * H) },
      { routeId: kal.id, userId: arif.id, body: "Warung Bu Sri is open again after the holiday — great stop before the last climb.", createdAt: ago(5 * H) },
      { routeId: mal.id, userId: budi.id, body: "Underpass near the station floods after heavy rain — take the overpass.", createdAt: ago(2 * D) },
    ],
  });

  // Condition reports
  const slippery = await prisma.conditionReport.create({
    data: {
      routeId: kal.id,
      userId: rani.id,
      type: "SLIPPERY",
      severity: "MEDIUM",
      title: "Slippery gravel after rain",
      description: "Slippery gravel after rain on the upper forest section (km 12–15).",
      kmStart: 12,
      kmEnd: 15,
      bannerLive: true,
      createdAt: ago(3 * H),
      expiresAt: new Date(NOW + 2 * D * 60_000),
    },
  });
  await prisma.conditionConfirmation.create({ data: { reportId: slippery.id, userId: dewi.id } });
  await prisma.conditionReport.create({
    data: { routeId: kal.id, userId: hafiz.id, type: "LANDSLIDE", severity: "HIGH", title: "Landslide debris", description: "Rocks across half the lane at km 13.", kmStart: 13, kmEnd: 13.2, createdAt: ago(2 * H), expiresAt: new Date(NOW + 3 * D * 60_000) },
  });
  const flood = await prisma.conditionReport.create({
    data: { routeId: mal.id, userId: budi.id, type: "FLOODING", severity: "URGENT", title: "Flooding at the underpass", description: "Malioboro City Loop underpass flooded, ankle-deep.", bannerLive: true, createdAt: ago(20), expiresAt: new Date(NOW + 1 * D * 60_000) },
  });
  for (const u of [dewi, rani, extras[0]]) await prisma.conditionConfirmation.create({ data: { reportId: flood.id, userId: u.id } });
  await prisma.conditionReport.create({
    data: { routeId: routes["ring-road-utara-bike-lane"].id, userId: dewi.id, type: "CONSTRUCTION", severity: "LOW", title: "Construction detour", description: "Bike lane closed at Jombor; detour via service road.", createdAt: ago(1 * D), expiresAt: new Date(NOW + 6 * D * 60_000), bannerLive: true },
  });
  await prisma.conditionReport.create({
    data: { routeId: routes["jalur-sawah-sleman-loop"].id, userId: extras[3].id, type: "LIGHTING", severity: "MEDIUM", title: "Street lights out", description: "Jl. Kaliurang km 7–9 street lights out — 9 riders affected.", createdAt: ago(5 * H), expiresAt: new Date(NOW + 3 * D * 60_000) },
  });

  // Saves & views for Musa
  for (const slug of ["kaliurang-forest-climb", "malioboro-city-loop", "prambanan-temple-loop", "jalur-sawah-sleman-loop", "ring-road-utara-bike-lane", "parangtritis-coastal-ride"]) {
    await prisma.savedRoute.create({ data: { userId: musa.id, routeId: routes[slug].id } });
  }
  for (const [i, slug] of ["kaliurang-forest-climb", "prambanan-temple-loop", "jalur-sawah-sleman-loop", "kotagede-heritage-run"].entries()) {
    await prisma.routeView.create({ data: { userId: musa.id, routeId: routes[slug].id, viewedAt: ago((i + 1) * 9 * H) } });
  }
  await prisma.savedRoute.create({ data: { userId: rani.id, routeId: kal.id } });

  // ───────────── Activity sessions (Profile "Recent sessions" + Home "This week")
  const sessionSeeds: [string, number, number, ActivityType][] = [
    // [route slug, minutes ago, avg km/h, activity]
    ["kaliurang-forest-climb", 1 * D + 2 * H, 10.2, "GRAVEL_CYCLING"],
    ["jalur-sawah-sleman-loop", 2 * D, 10.9, "RUNNING"],
    ["prambanan-temple-loop", 4 * D, 23.2, "ROAD_CYCLING"],
    ["jalur-sawah-sleman-loop", 8 * D, 10.4, "RUNNING"],
    ["ring-road-utara-bike-lane", 12 * D, 24.5, "ROAD_CYCLING"],
  ];
  for (const [slug, minAgo, kmh, activityType] of sessionSeeds) {
    const route = routes[slug];
    const path = route.path as unknown as LatLng[];
    const startedAt = ago(minAgo);
    const track = trackAlong(path, startedAt, kmh);
    const durationSec = Math.round((track.at(-1)!.t - track[0].t) / 1000);
    await prisma.activitySession.create({
      data: {
        userId: musa.id,
        routeId: route.id,
        activityType,
        status: "COMPLETED",
        startedAt,
        endedAt: new Date(track.at(-1)!.t),
        track: json(track),
        distanceKm: route.distanceKm,
        movingTimeSec: durationSec,
        elevationGainM: route.elevationGainM,
        progressPct: 100,
        summary: json({
          headline: "A strong, steady effort.",
          hardestSection: "Hardest section: the final climb.",
          paceConsistency: "Pace consistency: 88%.",
          nextTime: "Next time: start 15 minutes earlier.",
          consistencyPct: 88,
        }),
      },
    });
  }

  // ───────────── Community
  const channelDefs = [
    ["safety-alerts", "Safety alerts", "Hazards, lighting and road safety around Yogyakarta. Be specific about the location and time you saw it."],
    ["route-conditions", "Route conditions", "Surface, mud, closures and detours on routes."],
    ["gear-talk", "Gear talk", "Bikes, shoes, lights and where to get things fixed in Jogja."],
    ["meetups", "Meetups & group rides", "Plan joint runs and rides."],
    ["sleman-riders", "Sleman riders", "For riders and runners based in Sleman."],
    ["bantul-gunungkidul", "Bantul & Gunungkidul", "South and east of the city — coast, karst and hills."],
  ] as const;
  const channels: Record<string, { id: string }> = {};
  for (const [i, [slug, name, description]] of channelDefs.entries()) {
    channels[slug] = await prisma.channel.create({ data: { slug, name, description, sortOrder: i } });
  }
  const threadSeeds: [string, { id: string }, string, string, number, "RUNNERS" | "CYCLISTS" | "BOTH"][] = [
    ["safety-alerts", budi, "Malioboro underpass flooded right now", "Ankle-deep at 05:10, avoid on the night loop.", 20, "BOTH"],
    ["safety-alerts", extras[3], "Street lights out on Jl. Kaliurang km 7–9", "Bring a strong front light if you're out before 05:30.", 5 * H, "BOTH"],
    ["safety-alerts", dewi, "Stray dogs near Kalasan rice fields", "Two dogs chasing cyclists around 06:00, near the irrigation bridge.", 1 * D, "CYCLISTS"],
    ["route-conditions", rani, "Kaliurang gravel after the rain", "Loose and slippery from km 12. Lower tyre pressure.", 3 * H, "CYCLISTS"],
    ["gear-talk", hafiz, "Best bike shop for tubeless setup in Sleman?", "Looking for someone who knows gravel tubeless.", 2 * D, "CYCLISTS"],
    ["gear-talk", extras[0], "Running shoes for wet season", "What's grippy on wet asphalt and gravel?", 3 * D, "RUNNERS"],
    ["meetups", budi, "Sunday Parangtritis ride — who's in?", "Usual pace 25–28 km/h, regroup at Bantul.", 2 * D, "CYCLISTS"],
  ];
  for (const [ch, author, title, body, minAgo, affects] of threadSeeds) {
    const t = await prisma.thread.create({
      data: { channelId: channels[ch].id, authorId: author.id, title, body, affects, createdAt: ago(minAgo), lastActivityAt: ago(Math.max(1, minAgo - 30)) },
    });
    const replies = ["Thanks for the heads up!", "Confirmed, saw it this morning.", "Is it still there?"].slice(0, (title.length % 3) + 1);
    for (const [j, body] of replies.entries()) {
      await prisma.post.create({ data: { threadId: t.id, authorId: reviewers[(j + 2) % reviewers.length].id, body, createdAt: ago(Math.max(1, minAgo - 10 * (j + 1))) } });
    }
    await prisma.thread.update({ where: { id: t.id }, data: { replyCount: replies.length } });
  }

  // Meetups — always in the future relative to seeding time
  const nextSunday = new Date(NOW);
  nextSunday.setUTCDate(nextSunday.getUTCDate() + ((7 - nextSunday.getUTCDay()) % 7 || 7));
  nextSunday.setUTCHours(-2, 0, 0, 0); // 05:00 WIB = 22:00 UTC previous day
  const nightRun = new Date(NOW + 3 * D * 60_000);
  nightRun.setUTCHours(12, 30, 0, 0); // 19:30 WIB

  const paraGroup = await prisma.conversation.create({ data: { type: "GROUP", name: "Sunday Parangtritis Ride", lastMessageAt: ago(15) } });
  const paraMembers = [budi, dewi, musa, hafiz, rani, extras[0], extras[1], extras[2]];
  await prisma.meetup.create({
    data: {
      title: "Sunday ride to Parangtritis",
      description: "Road ride to the coast. Regroup at Bantul. Lights required.",
      activityType: "ROAD_CYCLING",
      startsAt: nextSunday,
      meetingPoint: "Tugu",
      distanceKm: 38.5,
      routeId: routes["parangtritis-coastal-ride"].id,
      organizerId: budi.id,
      conversationId: paraGroup.id,
      attendees: { create: paraMembers.map((u) => ({ userId: u.id })) },
    },
  });
  await prisma.conversationMember.createMany({ data: paraMembers.map((u) => ({ conversationId: paraGroup.id, userId: u.id, lastReadAt: u.id === musa.id ? ago(3 * H) : new Date() })) });
  const paraMsgs: [{ id: string }, string, number][] = [
    [budi, "Morning all! Meeting at Tugu 05:00 sharp on Sunday 🚴", 6 * H],
    [dewi, "I'm in. Anyone want to grab breakfast at Parangtritis after?", 5 * H],
    [hafiz, "Count me in for breakfast.", 4 * H],
    [budi, "Reminder: rear lights on, it's still dark at 05:00.", 2 * H],
    [rani, "Is the Bantul underpass flooded? Heard reports.", 40],
    [dewi, "Took the overpass yesterday, all good.", 15],
  ];
  for (const [u, body, m] of paraMsgs) await prisma.message.create({ data: { conversationId: paraGroup.id, senderId: u.id, body, createdAt: ago(m) } });

  const nightRunGroup = await prisma.conversation.create({ data: { type: "GROUP", name: "Night Runners Jogja", lastMessageAt: ago(35) } });
  const nightMembers = [sari, rani, extras[3], extras[4], extras[5], nightowl, musa];
  await prisma.conversationMember.createMany({ data: nightMembers.map((u) => ({ conversationId: nightRunGroup.id, userId: u.id })) });
  await prisma.meetup.create({
    data: {
      title: "Night run: Malioboro loop",
      activityType: "RUNNING",
      startsAt: nightRun,
      meetingPoint: "Titik Nol",
      distanceKm: 7.4,
      routeId: mal.id,
      organizerId: sari.id,
      conversationId: nightRunGroup.id,
      attendees: { create: [...nightMembers, ...extras.slice(0, 3), dewi, budi, hafiz, arif].filter((u, i, a) => a.findIndex((x) => x.id === u.id) === i).slice(0, 14).map((u) => ({ userId: u.id })) },
    },
  });
  await prisma.message.create({ data: { conversationId: nightRunGroup.id, senderId: sari.id, body: "See you at Titik Nol!", createdAt: ago(3 * H) } });
  const harassMsg = await prisma.message.create({
    data: { conversationId: nightRunGroup.id, senderId: nightowl.id, body: "[abusive message targeting another member]", createdAt: ago(35) },
  });

  const dm = await prisma.conversation.create({
    data: { type: "DIRECT", directKey: [musa.id, dewi.id].sort().join(":"), lastMessageAt: ago(50) },
  });
  await prisma.conversationMember.createMany({ data: [{ conversationId: dm.id, userId: musa.id, lastReadAt: ago(2 * H) }, { conversationId: dm.id, userId: dewi.id }] });
  await prisma.message.createMany({
    data: [
      { conversationId: dm.id, senderId: musa.id, body: "Hey Dewi, are you doing Kaliurang this weekend?", createdAt: ago(3 * H) },
      { conversationId: dm.id, senderId: dewi.id, body: "Yes! Saturday 05:30 from Pakem.", createdAt: ago(55) },
      { conversationId: dm.id, senderId: dewi.id, body: "Bring your gravel tyres 😄", createdAt: ago(50) },
    ],
  });

  // ───────────── Moderation
  for (const u of [rani, extras[3], extras[4]]) {
    await prisma.contentReport.create({ data: { reporterId: u.id, targetType: "MESSAGE", targetId: harassMsg.id, reason: "HARASSMENT", createdAt: ago(34) } });
  }
  for (const u of [dewi, hafiz]) {
    await prisma.contentReport.create({ data: { reporterId: u.id, targetType: "REVIEW", targetId: spamReview.id, reason: "SPAM", createdAt: ago(1 * D) } });
  }
  // Historic resolved reports for dashboard charts
  const reasons = ["SPAM", "SPAM", "SPAM", "INACCURATE", "INACCURATE", "HARASSMENT", "UNSAFE", "OTHER"] as const;
  for (let i = 0; i < 14; i++) {
    const createdAt = ago((i % 7) * D + (i % 5) * H + 30);
    await prisma.contentReport.create({
      data: {
        reporterId: reviewers[i % reviewers.length].id,
        targetType: "POST",
        targetId: `historic-${i}`,
        reason: reasons[i % reasons.length],
        status: "RESOLVED",
        resolution: "REMOVE_CONTENT",
        resolvedById: [musa, dimas, sari][i % 3].id,
        resolvedAt: new Date(createdAt.getTime() + (60 + (i % 6) * 25) * 60_000),
        createdAt,
      },
    });
  }

  await prisma.escalation.create({
    data: { raisedById: sari.id, targetUserId: nightowl.id, reason: "Repeat harassment by @nightowl_jgj — third incident this month.", createdAt: ago(30) },
  });

  const todayLocal = new Date(NOW + 7 * 3_600_000);
  const shiftEnd = new Date(Date.UTC(todayLocal.getUTCFullYear(), todayLocal.getUTCMonth(), todayLocal.getUTCDate(), 18 - 7, 0));
  const endsAt = shiftEnd.getTime() > NOW ? shiftEnd : new Date(NOW + 4 * 3_600_000);
  await prisma.moderatorShift.createMany({
    data: [musa, dimas, sari].map((u) => ({ userId: u.id, startsAt: ago(3 * H), endsAt })),
  });

  await prisma.moderationLog.createMany({
    data: [
      { actorId: dimas.id, action: "APPROVE_ROUTE", targetType: "ROUTE", targetId: routes["imogiri-hill-repeats"].id, summary: "approved route Imogiri Hill Repeats", createdAt: ago(5 * H) },
      { actorId: musa.id, action: "REJECT_ROUTE", targetType: "ROUTE", targetId: routes["gunungkidul-cliff-trail"].id, summary: "rejected route Gunungkidul Cliff Trail — crosses private farmland", createdAt: ago(2 * H + 45) },
      { actorId: sari.id, action: "REMOVE_CONTENT", targetType: "MESSAGE", targetId: "historic", summary: "removed a message in Night Runners Jogja — harassment", createdAt: ago(2 * H + 20) },
      { actorId: null, action: "AUTO_BANNER", targetType: "CONDITION", targetId: flood.id, summary: "System auto-published hazard banner on Malioboro City Loop — 4 confirmations", createdAt: ago(15) },
      { actorId: dimas.id, action: "WARN_USER", targetType: "USER", targetId: spammer.id, summary: "warned user @fastrider99 — repeated spam", createdAt: ago(1 * H + 5) },
    ],
  });
  await prisma.route.update({ where: { id: routes["imogiri-hill-repeats"].id }, data: { reviewedById: dimas.id, reviewedAt: ago(5 * H) } });

  await prisma.notification.createMany({
    data: [
      { userId: musa.id, type: "ROUTE_APPROVED", title: "Imogiri Hill Repeats was approved", body: "41 riders viewed it", link: "/routes/imogiri-hill-repeats", createdAt: ago(5 * H) },
      { userId: musa.id, type: "HAZARD_ON_SAVED_ROUTE", title: "Slippery gravel after rain", body: "Kaliurang Forest Climb · km 12–15", link: `/routes/${kal.slug}`, createdAt: ago(3 * H) },
      { userId: musa.id, type: "HAZARD_ON_SAVED_ROUTE", title: "Flooding at the underpass", body: "Malioboro City Loop", link: `/routes/${mal.slug}`, createdAt: ago(20) },
    ],
  });

  const counts = {
    users: await prisma.user.count(),
    routes: await prisma.route.count(),
    threads: await prisma.thread.count(),
    messages: await prisma.message.count(),
  };
  console.log("Seeded:", counts);
  console.log("Demo logins (password viterail123): rani@example.com (member), musa@example.com (moderator), admin@example.com (admin)");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
