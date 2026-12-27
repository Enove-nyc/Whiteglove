"use client";

type Pin = { id: string; name: string; lat: number; lng: number; kind?: string; photo?: string };

/** Static day map: pins placed by latitude and longitude. No map library, so it cannot stay on "Loading map…". */
export default function DayMapPins({ markers, height = 280 }: { markers: Pin[]; height?: number }) {
  const pins = markers.filter((m) => Number.isFinite(m.lat) && Number.isFinite(m.lng));
  if (!pins.length) return null;
  const lats = pins.map((p) => p.lat);
  const lngs = pins.map((p) => p.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const latSpan = Math.max(maxLat - minLat, 0.01);
  const lngSpan = Math.max(maxLng - minLng, 0.01);
  const placed = pins.map((pin) => ({
    pin,
    left: 22 + ((pin.lng - minLng) / lngSpan) * 56,
    top: 28 + ((maxLat - pin.lat) / latSpan) * 48,
  }));
  return (
    <div data-testid="day-map-pins" style={{ position: "relative", height, borderRadius: 12, overflow: "hidden", background: "radial-gradient(circle at 20% 20%, #f7f1df 0, transparent 28%), linear-gradient(160deg, #cfe3ef, #e7efd8 55%, #f4efe4)", border: "1px solid #d6d3cd" }}>
      <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
        {placed.slice(1).map((point, i) => {
          const prev = placed[i];
          const mx = (prev.left + point.left) / 2;
          const my = Math.min(prev.top, point.top) - 12;
          return <path key={point.pin.id} d={`M ${prev.left} ${prev.top} Q ${mx} ${my} ${point.left} ${point.top}`} fill="none" stroke="#15204A" strokeWidth="0.8" strokeDasharray="2 1.5" />;
        })}
      </svg>
      <span style={{ position: "absolute", left: 8, bottom: 6, fontSize: 10, fontWeight: 700, letterSpacing: "0.08em", color: "#15204A", background: "rgba(255,255,255,.8)", borderRadius: 999, padding: "2px 6px" }}>{pins.length} {pins.length === 1 ? "stop" : "stops"}</span>
      {placed.map(({ pin, left, top }, i) => {
        return (
          <div key={pin.id} data-testid="day-map-pin" style={{ position: "absolute", left: left + "%", top: top + "%", transform: "translate(-50%, -50%)", textAlign: "center", width: 0 }}>
            {pin.photo ? <img src={pin.photo} alt="" style={{ width: 36, height: 36, objectFit: "cover", borderRadius: 8, border: "2px solid #fff", boxShadow: "0 1px 3px rgba(21,32,74,.35)", marginLeft: -18 }} /> : <span aria-hidden="true" style={{ display: "inline-block", width: 14, height: 14, borderRadius: "50% 50% 50% 0", transform: "rotate(-45deg)", background: "#15204A", border: "2px solid #fff", marginLeft: -7 }} />}
            <span style={{ position: "absolute", top: "100%", left: "50%", transform: left < 34 ? "translateX(-12%)" : left > 66 ? "translateX(-88%)" : "translateX(-50%)", marginTop: 6, display: "block", width: "max-content", maxWidth: 132, fontSize: 11, fontWeight: 600, lineHeight: 1.25, color: "#15204A", background: "rgba(255,255,255,.92)", borderRadius: 6, padding: "2px 5px", whiteSpace: "normal" }}>{i + 1}. {pin.name}</span>
          </div>
        );
      })}
    </div>
  );
}
