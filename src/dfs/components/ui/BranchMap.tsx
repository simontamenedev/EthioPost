"use client";
import { useEffect, useMemo, useState } from "react";
import { APIProvider, AdvancedMarker, InfoWindow, Map, Pin, useMap, useMapsLibrary } from "@vis.gl/react-google-maps";
import type { Branch } from "../../lib/schemas";

const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "AIzaSyDOOsHW2T6u9p359fyleCP4LkSa_wQ9Z84";
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAP_ID || "AIzaSyDOOsHW2T6u9p359fyleCP4LkSa_wQ9Z84"; // AdvancedMarker needs a mapId
const CENTER = { lat: 9.1, lng: 40.5 }; // Ethiopia

type Point = { branch: Branch; lat: number; lng: number };
const colorOf = (b: Branch) => (b.is_active ? "#059669" : "#6b7280");

function FitBounds({ points }: { points: Point[] }) {
  const map = useMap();
  const core = useMapsLibrary("core");
  useEffect(() => {
    if (!map || !core || points.length === 0) return;
    if (points.length === 1) { map.setCenter(points[0]!); map.setZoom(9); return; }
    const bounds = new core.LatLngBounds();
    points.forEach((p) => bounds.extend({ lat: p.lat, lng: p.lng }));
    map.fitBounds(bounds, 64);
  }, [map, core, points]);
  return null;
}

export default function BranchMap({ branches, loading }: { branches: Branch[]; loading?: boolean }) {
  const [selected, setSelected] = useState<Point | null>(null);
  const [satellite, setSatellite] = useState(false);

  // Coordinates are optional and may arrive as strings, so normalise and drop invalid ones.
  const points = useMemo<Point[]>(
    () => branches.flatMap((b) => {
      const lat = Number(b.latitude), lng = Number(b.longitude);
      return b.latitude == null || b.longitude == null || Number.isNaN(lat) || Number.isNaN(lng)
        ? [] : [{ branch: b, lat, lng }];
    }),
    [branches],
  );

  const shell = "relative mb-4 h-[360px] w-full overflow-hidden rounded-xl border border-black/10 bg-white";

  if (loading) return <div className={`${shell} animate-pulse`} aria-busy />;

  if (!KEY) {
    return (
      <div className={`${shell} grid place-items-center p-4 text-center text-sm text-slate-600`}>
        <p>Set NEXT_PUBLIC_GOOGLE_MAPS_API_KEY in .env.local to show the map.</p>
      </div>
    );
  }

  return (
    <div className={shell}>
      <APIProvider apiKey={KEY}>
        <Map
          style={{ width: "100%", height: "100%" }} defaultCenter={CENTER} defaultZoom={6}
          mapId={MAP_ID} mapTypeId={satellite ? "hybrid" : "roadmap"} mapTypeControl={false}
          gestureHandling="greedy" onClick={() => setSelected(null)}
        >
          <FitBounds points={points} />
          {points.map((p) => (
            <AdvancedMarker key={p.branch.id} position={{ lat: p.lat, lng: p.lng }} title={p.branch.name} onClick={() => setSelected(p)}>
              <Pin background={colorOf(p.branch)} borderColor="#fff" glyphColor="#fff" />
            </AdvancedMarker>
          ))}
          {selected && (
            <InfoWindow position={{ lat: selected.lat, lng: selected.lng }} pixelOffset={[0, -40]} onCloseClick={() => setSelected(null)}>
              <div className="max-w-[220px] p-1 text-xs text-gray-800">
                <p className="text-sm font-semibold">{selected.branch.name}</p>
                <p className="text-gray-600">{selected.branch.code} · {selected.branch.region_name}</p>
                <p className="mt-1">{selected.branch.is_active ? "Active" : "Inactive"}</p>
              </div>
            </InfoWindow>
          )}
        </Map>
      </APIProvider>
      <button type="button" onClick={() => setSatellite((s) => !s)} className="absolute left-3 top-3 rounded bg-white px-3 py-1.5 text-sm font-medium text-slate-900 shadow">
        {satellite ? "Map view" : "Satellite view"}
      </button>
      <p className="absolute bottom-6 right-3 rounded bg-white/90 px-2.5 py-1 text-xs text-slate-900 shadow">
        {points.length} of {branches.length} branches have coordinates
      </p>
    </div>
  );
}