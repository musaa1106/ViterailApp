import L from "leaflet";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Marker, useMapEvents } from "react-leaflet";
import { api, errorMessage, mediaUrl } from "../lib/api";
import { POI_LABEL, POI_TYPES, titleCase } from "../lib/format";
import type { LatLng, PhotoLite, Review, Severity } from "../lib/types";
import { Icon } from "./Icon";
import { RouteMap, divIcon } from "./RouteMap";
import { Field } from "./ui";

/** Forms shared by the route page (04) and the Contribute shortcuts (Upload photos, Leave a review, Report a condition). */

export const CONDITION_TYPES = ["SLIPPERY", "FLOODING", "LANDSLIDE", "LIGHTING", "CONSTRUCTION", "TRAFFIC", "OTHER"] as const;

const PHOTO_TYPES = "image/jpeg,image/png,image/webp";

async function uploadPhotos(routeId: string, files: File[], extra: { reviewId?: string; poiId?: string } = {}) {
  const form = new FormData();
  files.slice(0, 10).forEach((f) => form.append("photos", f));
  if (extra.reviewId) form.append("reviewId", extra.reviewId);
  if (extra.poiId) form.append("poiId", extra.poiId);
  return api<{ message: string }>(`/routes/${routeId}/photos`, { form });
}

/** Small thumbnails; the viewer's own photos still awaiting a moderator are labelled. */
export function PhotoStrip({ photos }: { photos: PhotoLite[] }) {
  if (!photos.length) return null;
  return (
    <div className="photo-strip">
      {photos.map((p) => (
        <Thumb key={p.id} url={p.url} pending={p.status === "PENDING"} alt={p.caption ?? ""} />
      ))}
    </div>
  );
}

function Thumb({ url, pending, alt }: { url: string; pending?: boolean; alt?: string }) {
  const [broken, setBroken] = useState(false);
  const src = mediaUrl(url);
  return (
    <div className="ph">
      {src && !broken ? <img src={src} alt={alt ?? ""} onError={() => setBroken(true)} /> : <Icon name="Camera" size={18} />}
      {pending && <span className="pending">Awaiting approval</span>}
    </div>
  );
}

/** Picks up to 10 photos and previews them before upload. */
function PhotoPicker({ files, onChange, label = "Add photos", max = 10 }: { files: File[]; onChange: (f: File[]) => void; label?: string; max?: number }) {
  const input = useRef<HTMLInputElement>(null);
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);
  return (
    <div className="stack g8">
      <div className="photo-strip">
        {previews.map((u, i) => (
          <div key={u} className="ph">
            <img src={u} alt="" />
            <button type="button" aria-label="Remove photo" onClick={() => onChange(files.filter((_, j) => j !== i))} style={{ position: "absolute", top: 2, right: 2, width: 20, height: 20, borderRadius: 10, border: 0, background: "rgba(12,21,20,.7)", color: "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Icon name="Close" size={12} />
            </button>
          </div>
        ))}
        {files.length < max && (
          <button type="button" className="ph" onClick={() => input.current?.click()} style={{ border: "1.5px dashed var(--neutral-400)", background: "var(--neutral-0)", cursor: "pointer", flexDirection: "column", gap: 2 }} aria-label={label}>
            <Icon name="Camera" size={18} />
            <span style={{ fontSize: 10, fontWeight: 600 }}>{files.length ? "More" : "Photo"}</span>
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept={PHOTO_TYPES}
        multiple={max > 1}
        hidden
        onChange={(e) => {
          onChange([...files, ...Array.from(e.target.files ?? [])].slice(0, max));
          e.target.value = "";
        }}
      />
    </div>
  );
}

/** "Rate this route" / "Update your review": one review per rider, with optional photos. */
export function ReviewForm({ routeId, mine, onSaved }: { routeId: string; mine: Review | null; onSaved: (message: string) => void }) {
  const [rating, setRating] = useState(mine?.rating ?? 0);
  const [body, setBody] = useState(mine?.body ?? "");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setRating(mine?.rating ?? 0);
    setBody(mine?.body ?? "");
  }, [mine?.id, mine?.rating, mine?.body]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!rating) return setErr("Tap a star to rate the route.");
    setBusy(true);
    setErr(null);
    try {
      const review = await api<{ id: string }>(`/routes/${routeId}/reviews`, { body: { rating, body } });
      if (files.length) await uploadPhotos(routeId, files, { reviewId: review.id });
      setFiles([]);
      onSaved(files.length ? "Review saved. Your photos appear once a moderator approves them." : mine ? "Review updated" : "Review posted");
    } catch (e2) {
      setErr(errorMessage(e2));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="stack g12">
      <p className="t-label">{mine ? "Update your review" : "Rate this route"}</p>
      <div className="row g4" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => setRating(n)} style={{ background: "none", border: 0, padding: 2, cursor: "pointer" }}>
            <Icon name="Star" size={26} color={n <= rating ? "var(--green-700)" : "var(--neutral-100)"} />
          </button>
        ))}
      </div>
      <textarea className="input" rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="How was it? Surface, shade, traffic, warungs…" maxLength={2000} aria-label="Your review" />
      <PhotoPicker files={files} onChange={setFiles} label="Add photos to your review" />
      {err && <p className="helper error">{err}</p>}
      <button className="btn btn-dark" style={{ alignSelf: "flex-start" }} disabled={busy}>
        {busy ? "Saving…" : mine ? "Update review" : "Post review"}
      </button>
    </form>
  );
}

/** Photos for the route's gallery (go to the moderation queue first). */
export function PhotoUploadForm({ routeId, onDone, onCancel }: { routeId: string; onDone: (message: string) => void; onCancel?: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!files.length) return setErr("Choose at least one photo.");
    setBusy(true);
    setErr(null);
    try {
      const r = await uploadPhotos(routeId, files);
      setFiles([]);
      onDone(r.message);
    } catch (e2) {
      setErr(errorMessage(e2));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="stack g16">
      <PhotoPicker files={files} onChange={setFiles} />
      <p className="t-caption c-600">JPEG, PNG or WebP, up to 10 at a time. A moderator checks photos before they appear.</p>
      {err && <p className="helper error">{err}</p>}
      <div className="btn-row">
        {onCancel && (
          <button type="button" className="btn btn-outline-light" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button className="btn btn-dark" disabled={busy}>
          {busy ? "Uploading…" : "Upload photos"} <Icon name="Upload" size={18} />
        </button>
      </div>
    </form>
  );
}

/** "Report a condition": hazard type, severity, where, details. */
export function ReportConditionForm({ routeId, maxKm, onCancel, onDone }: { routeId: string; maxKm: number; onCancel: () => void; onDone: () => void }) {
  const [type, setType] = useState<(typeof CONDITION_TYPES)[number]>("SLIPPERY");
  const [severity, setSeverity] = useState<Severity>("MEDIUM");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [kmStart, setKmStart] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api(`/routes/${routeId}/conditions`, {
        body: { type, severity, title: title || titleCase(type), description, ...(kmStart && { kmStart: Math.min(maxKm, Number(kmStart)) }) },
      });
      onDone();
    } catch (e2) {
      setErr(errorMessage(e2));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="stack g20">
      <div className="stack g10">
        <p className="t-label-sm">What did you see?</p>
        <div className="row g8 wrap">
          {CONDITION_TYPES.map((t) => (
            <button type="button" key={t} className={`chip ${type === t ? "selected" : ""}`} onClick={() => setType(t)}>
              {titleCase(t)}
            </button>
          ))}
        </div>
      </div>
      <div className="stack g10">
        <p className="t-label-sm">How serious?</p>
        <div className="row g8 wrap">
          {(["LOW", "MEDIUM", "HIGH", "URGENT"] as const).map((s) => (
            <button type="button" key={s} className={`chip ${severity === s ? "selected" : ""}`} onClick={() => setSeverity(s)}>
              {titleCase(s)}
            </button>
          ))}
        </div>
      </div>
      <Field label="Short title">
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Slippery gravel after rain" maxLength={120} />
      </Field>
      <Field label="Where on the route? (km, optional)">
        <input className="input" type="number" inputMode="decimal" min={0} max={maxKm} step={0.1} value={kmStart} onChange={(e) => setKmStart(e.target.value)} placeholder={`0 – ${maxKm}`} />
      </Field>
      <Field label="Details">
        <textarea className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Say where and when, and whether it affects runners, cyclists or both…" maxLength={2000} />
      </Field>
      {err && <p className="helper error">{err}</p>}
      <div className="btn-row">
        <button type="button" className="btn btn-outline-light" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn btn-dark" disabled={busy}>
          Post update <Icon name="Arrow" size={18} />
        </button>
      </div>
    </form>
  );
}

/** Map pin for a point of interest: category label in a pill (13). */
export const poiIcon = (type: string, n: number) =>
  L.divIcon({ className: "", html: `<span class="poi-marker"><span class="poi-dot">${n}</span>${POI_LABEL[type] ?? "Point"}</span>`, iconSize: [0, 0], iconAnchor: [0, 0] });

function PinDrop({ pin, onPick }: { pin: [number, number] | null; onPick: (p: [number, number]) => void }) {
  useMapEvents({ click: (e) => onPick([+e.latlng.lat.toFixed(6), +e.latlng.lng.toFixed(6)]) });
  return pin ? <Marker position={pin} icon={divIcon("pin-drop", "", 22)} interactive={false} /> : null;
}

/** "Add a point of interest": drop a pin near the route, choose a category, name it, optional photo. */
export function AddPoiForm({ routeId, path, onCancel, onDone }: { routeId: string; path: LatLng[]; onCancel: () => void; onDone: (message: string) => void }) {
  const [pin, setPin] = useState<[number, number] | null>(null);
  const [type, setType] = useState<(typeof POI_TYPES)[number]>("WATER");
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!pin) return setErr("Tap the map to drop a pin where it is.");
    if (name.trim().length < 2) return setErr("Give it a name, e.g. “Warung Bu Sri”.");
    setBusy(true);
    setErr(null);
    try {
      const poi = await api<{ id: string }>(`/routes/${routeId}/pois`, { body: { type, name: name.trim(), lat: pin[0], lng: pin[1], ...(notes.trim() && { notes: notes.trim() }) } });
      if (files.length) await uploadPhotos(routeId, files, { poiId: poi.id });
      onDone(files.length ? "Point added. Its photo appears once a moderator approves it." : "Point added to the map");
    } catch (e2) {
      setErr(errorMessage(e2));
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="stack g16">
      <div className="map-box" style={{ height: 240 }}>
        <RouteMap lines={[{ id: routeId, path, weight: 5 }]}>
          <PinDrop pin={pin} onPick={setPin} />
        </RouteMap>
      </div>
      <p className="t-caption c-600">{pin ? "Pin dropped. Tap again to move it." : "Tap the map to drop a pin (within 1 km of the route)."}</p>
      <div className="stack g10">
        <p className="t-label-sm">Category</p>
        <div className="row g8 wrap">
          {POI_TYPES.map((t) => (
            <button type="button" key={t} className={`chip ${type === t ? "selected" : ""}`} onClick={() => setType(t)}>
              {POI_LABEL[t]}
            </button>
          ))}
        </div>
      </div>
      <Field label="Name">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Warung Bu Sri" maxLength={80} />
      </Field>
      <Field label="Notes (optional)">
        <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Opening hours, what they have…" maxLength={300} />
      </Field>
      <PhotoPicker files={files} onChange={setFiles} label="Add a photo" max={1} />
      {err && <p className="helper error">{err}</p>}
      <div className="btn-row">
        <button type="button" className="btn btn-outline-light" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn btn-dark" disabled={busy}>
          {busy ? "Adding…" : "Add point"} <Icon name="Pin" size={18} />
        </button>
      </div>
    </form>
  );
}
