import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Crosshair, MagnifyingGlass } from "@phosphor-icons/react";

interface SiteLocationPickerProps {
  lat: string;
  lng: string;
  radiusM: string;
  geofenceEnabled?: boolean;
  onChange: (next: { lat: string; lng: string }) => void;
}

const DEFAULT_LAT = 22.5726;
const DEFAULT_LNG = 88.3639;

function parseCoord(raw: string, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export const SiteLocationPicker: React.FC<SiteLocationPickerProps> = ({
  lat,
  lng,
  radiusM,
  geofenceEnabled = true,
  onChange,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const initLat = parseCoord(lat, DEFAULT_LAT);
    const initLng = parseCoord(lng, DEFAULT_LNG);
    const initRad = Math.max(10, Number(radiusM) || 200);

    const map = L.map(el, {
      center: [initLat, initLng],
      zoom: 15,
      zoomControl: true,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap",
      maxZoom: 19,
    }).addTo(map);

    const pinIcon = L.divIcon({
      className: "warden-map-pin",
      html: `<div style="width:20px;height:20px;border-radius:50%;background:#0f766e;border:3px solid #ffffff;box-shadow:0 3px 10px rgba(15,23,42,0.35);"></div>`,
      iconSize: [20, 20],
      iconAnchor: [10, 10],
    });

    const marker = L.marker([initLat, initLng], {
      icon: pinIcon,
      draggable: true,
    }).addTo(map);

    const circle = L.circle([initLat, initLng], {
      radius: initRad,
      color: "#0f766e",
      fillColor: "#0f766e",
      fillOpacity: 0.14,
      weight: 2,
    }).addTo(map);

    const commitLatLng = (nextLat: number, nextLng: number) => {
      marker.setLatLng([nextLat, nextLng]);
      circle.setLatLng([nextLat, nextLng]);
      onChangeRef.current({
        lat: nextLat.toFixed(6),
        lng: nextLng.toFixed(6),
      });
    };

    marker.on("dragend", () => {
      const pos = marker.getLatLng();
      commitLatLng(pos.lat, pos.lng);
      setStatusMsg("");
    });

    map.on("click", (e: L.LeafletMouseEvent) => {
      commitLatLng(e.latlng.lat, e.latlng.lng);
      setStatusMsg("");
    });

    mapRef.current = map;
    markerRef.current = marker;
    circleRef.current = circle;

    const timer = window.setTimeout(() => {
      map.invalidateSize();
    }, 120);

    return () => {
      window.clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
    };
  }, []);

  // Keep marker, geofence circle, and map center in sync with typed Lat/Lng/Radius
  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    const circle = circleRef.current;
    if (!map || !marker || !circle) return;

    const nLat = parseCoord(lat, DEFAULT_LAT);
    const nLng = parseCoord(lng, DEFAULT_LNG);
    const nRad = Math.max(10, Number(radiusM) || 200);

    const cur = marker.getLatLng();
    if (Math.abs(cur.lat - nLat) > 1e-5 || Math.abs(cur.lng - nLng) > 1e-5) {
      marker.setLatLng([nLat, nLng]);
      circle.setLatLng([nLat, nLng]);
      map.panTo([nLat, nLng]);
    }
    circle.setRadius(nRad);
    circle.setStyle({
      opacity: geofenceEnabled ? 0.9 : 0.18,
      fillOpacity: geofenceEnabled ? 0.14 : 0.03,
      dashArray: geofenceEnabled ? undefined : "6 6",
    });
  }, [lat, lng, radiusM, geofenceEnabled]);

  const handleSearch = async () => {
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setStatusMsg("");
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`,
        { headers: { Accept: "application/json" } }
      );
      if (!res.ok) throw new Error("Place lookup failed");
      const data = (await res.json()) as { lat?: string; lon?: string; display_name?: string }[];
      if (!data.length || !data[0].lat || !data[0].lon) {
        setStatusMsg("No matching place found. Try a broader query or click on the map.");
        return;
      }
      const nLat = Number(data[0].lat);
      const nLng = Number(data[0].lon);
      if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) {
        setStatusMsg("Invalid coordinates returned.");
        return;
      }
      mapRef.current?.setView([nLat, nLng], 16);
      markerRef.current?.setLatLng([nLat, nLng]);
      circleRef.current?.setLatLng([nLat, nLng]);
      onChange({ lat: nLat.toFixed(6), lng: nLng.toFixed(6) });
      setStatusMsg(data[0].display_name ? data[0].display_name.split(",").slice(0, 2).join(",") : "");
    } catch {
      setStatusMsg("Could not search place right now. Click the map or enter coordinates manually.");
    } finally {
      setSearching(false);
    }
  };

  const handleGps = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setStatusMsg("Geolocation is not supported in this browser.");
      return;
    }
    setLocating(true);
    setStatusMsg("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nLat = pos.coords.latitude;
        const nLng = pos.coords.longitude;
        mapRef.current?.setView([nLat, nLng], 16);
        markerRef.current?.setLatLng([nLat, nLng]);
        circleRef.current?.setLatLng([nLat, nLng]);
        onChange({ lat: nLat.toFixed(6), lng: nLng.toFixed(6) });
        setStatusMsg("Centered on current GPS location");
        setLocating(false);
      },
      () => {
        setStatusMsg("Unable to access GPS. Allow location permission or pick on the map.");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div className="stack-2">
      <div className="row-between" style={{ gap: 8 }}>
        <div style={{ position: "relative", flex: 1 }}>
          <input
            type="text"
            className="field-input"
            placeholder="Search place (e.g. IIT Dhanbad, Howrah Yard)"
            aria-label="Search site location"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                void handleSearch();
              }
            }}
          />
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm glass-interactive"
          disabled={searching || !query.trim()}
          onClick={() => void handleSearch()}
        >
          <MagnifyingGlass size={14} aria-hidden="true" /> {searching ? "Finding..." : "Find"}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm glass-interactive"
          disabled={locating}
          onClick={handleGps}
          title="Center map on your current GPS location"
        >
          <Crosshair size={14} aria-hidden="true" /> {locating ? "GPS..." : "GPS"}
        </button>
      </div>

      <div
        ref={containerRef}
        aria-label="Interactive site location map"
        style={{
          height: 220,
          width: "100%",
          borderRadius: 14,
          overflow: "hidden",
          border: "1px solid var(--border-subtle)",
          background: "rgba(15, 23, 42, 0.04)",
        }}
      />

      <div className="row-between" style={{ fontSize: 11.5 }}>
        <span className="muted">Click map or drag pin to place geofence center</span>
        {statusMsg && <span className="secondary truncate" style={{ maxWidth: 260 }}>{statusMsg}</span>}
      </div>
    </div>
  );
};
