// Shapes returned by the Viterail API (only the fields the screens use).

export type Activity = "RUNNING" | "TRAIL_RUNNING" | "ROAD_CYCLING" | "GRAVEL_CYCLING" | "MOUNTAIN_BIKING";
export type Surface = "ASPHALT" | "GRAVEL" | "DIRT" | "MIXED";
export type Traffic = "LOW" | "MEDIUM" | "HIGH";
export type Lighting = "WELL_LIT" | "PARTLY_LIT" | "UNLIT";
export type Severity = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export type Role = "MEMBER" | "MODERATOR" | "ADMIN";
export type LatLng = [number, number] | [number, number, number];

export interface UserCard {
  id: string;
  name: string;
  handle: string;
  avatarUrl: string | null;
}

export interface Me extends UserCard {
  email: string;
  bio: string | null;
  regency: string | null;
  activities: Activity[];
  role: Role;
  weeklyGoalKm: number;
  offRouteAlerts: boolean;
  offRouteDistanceM: number;
  offRouteSeconds: number;
  hazardAlerts: boolean;
  groupMessageAlerts: boolean;
  pushEnabled: boolean;
  lightingTips: boolean;
  createdAt: string;
}

export interface ConditionLite {
  id: string;
  type: string;
  severity: Severity;
  title: string;
  createdAt: string;
}

export interface RouteCardData {
  id: string;
  slug: string;
  name: string;
  activityType: Activity;
  area: string;
  regency: string;
  distanceKm: number;
  elevationGainM: number;
  surface: Surface;
  trafficDensity: Traffic;
  lighting: Lighting;
  estDurationMin: number | null;
  coverPhotoUrl: string | null;
  rating: number | null;
  reviewCount: number;
  saved: boolean;
  latestCondition: ConditionLite | null;
  previewPath?: LatLng[];
  path?: LatLng[];
  viewedAt?: string;
}

export interface Condition extends ConditionLite {
  routeId: string;
  description: string;
  kmStart: number | null;
  kmEnd: number | null;
  status: string;
  bannerLive: boolean;
  verifiedAt: string | null;
  expiresAt: string | null;
  user?: UserCard;
  route?: { id: string; name: string; slug?: string };
  confirmations: number;
}

export interface Direction {
  km: number;
  street: string;
  maneuver: string;
  instruction: string;
}

export interface RouteDetail extends RouteCardData {
  description: string;
  maxElevationM: number | null;
  maxGradePct: number | null;
  surfaceBreakdown: Partial<Record<Surface, number>> | null;
  lightingNote: string | null;
  directions: Direction[] | null;
  hideEndpoints: boolean;
  status: string;
  source: string;
  author: UserCard | null;
  pois: Poi[];
  photos: { id: string; url: string; caption: string | null; uploader: UserCard }[];
  reviews: Review[];
  myReview: Review | null;
  comments: { id: string; body: string; createdAt: string; user: UserCard }[];
  conditions: Condition[];
  path: LatLng[];
  saveCount: number;
  photoCount: number;
  elevationProfile: { km: number; ele: number; gradePct: number }[];
  bestTime: { start: string; end: string; sunrise: string; sunset: string; rainWarning: string | null } | null;
  lightingWarning: string | null;
}

export interface PhotoLite {
  id: string;
  url: string;
  caption: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
}

export interface Poi {
  id: string;
  type: string;
  name: string;
  lat: number;
  lng: number;
  kmMark: number | null;
  notes: string | null;
  addedBy?: UserCard | null;
  photos: PhotoLite[];
}

export interface Review {
  id: string;
  rating: number;
  body: string;
  createdAt: string;
  user: UserCard;
  photos: PhotoLite[];
}

export interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface Thread {
  id: string;
  title: string;
  body: string;
  affects: string;
  replyCount: number;
  lastActivityAt: string;
  createdAt: string;
  pinned: boolean;
  locked: boolean;
  author: UserCard;
  channel?: { slug: string; name: string };
  route?: { id: string; name: string; slug: string } | null;
}

export interface Meetup {
  id: string;
  title: string;
  description: string;
  activityType: Activity;
  startsAt: string;
  meetingPoint: string;
  distanceKm: number | null;
  conversationId: string | null;
  route?: { id: string; name: string; slug: string; distanceKm?: number } | null;
  goingCount: number;
  attendeesPreview?: UserCard[];
  going?: boolean;
}

export interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  createdAt: string;
  sender: UserCard;
}

export interface Conversation {
  id: string;
  type: "DIRECT" | "GROUP";
  name: string | null;
  otherUser: UserCard | null;
  memberCount: number;
  meetup: { id: string; startsAt: string; meetingPoint: string; activityType: Activity } | null;
  lastMessage: Message | null;
  lastMessageAt: string | null;
  unread: number;
}

export interface Session {
  id: string;
  routeId: string | null;
  activityType: Activity;
  status: "ACTIVE" | "PAUSED" | "COMPLETED" | "DISCARDED";
  startedAt: string;
  endedAt: string | null;
  distanceKm: number;
  movingTimeSec: number;
  elevationGainM: number;
  elapsedSec: number;
  avgSpeedKmh?: number;
  offRouteEvents?: number;
  summary?: {
    headline: string;
    hardestSection: string;
    paceConsistency: string;
    nextTime: string;
    consistencyPct: number;
    splits: { km: number; speedKmh: number; gradePct?: number }[];
    hardest: { fromKm: number; toKm: number } | null;
  } | null;
  track?: { lat: number; lng: number; ele?: number; t: number }[];
  route?: { id: string; name: string; slug: string } | null;
}

export interface NavState {
  progressPct: number;
  remainingKm: number;
  distanceFromRouteM: number;
  nextStep: (Direction & { inM: number }) | null;
  thenStep: Direction | null;
  offRoute: { active: boolean; justTriggered: boolean; distanceM: number; forSec: number; message: string | null };
}

export interface QueueItem {
  kind: "ROUTE" | "REPORT" | "CONDITION" | "PHOTO";
  id: string;
  title: string;
  subtitle: string;
  priority: Severity;
  createdAt: string;
  author: UserCard | null;
}

export interface Page<T> {
  items: T[];
  nextCursor?: string | null;
  total?: number;
}
