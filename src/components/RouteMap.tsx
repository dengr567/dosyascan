"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { LatLon, Stop } from "@/lib/dv/types";

interface Props {
  stops: (Stop & { n: number })[];
  start: LatLon | null;
  end: LatLon | null;
  selected: string | null;
  onSelect: (key: string) => void;
}

function numIcon(n: number | string, cls: string) {
  return L.divIcon({
    className: "",
    html: `<div class="dv-pin ${cls}">${n}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

export default function RouteMap({ stops, start, end, selected, onSelect }: Props) {
  const elRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const markersRef = useRef<Map<string, L.Marker>>(new Map());

  useEffect(() => {
    if (!elRef.current || mapRef.current) return;
    const map = L.map(elRef.current, { zoomControl: true }).setView([55.7558, 37.6173], 10);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "© OpenStreetMap",
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    markersRef.current.clear();

    const line: L.LatLngTuple[] = [];
    if (start) {
      line.push([start.lat, start.lon]);
      L.marker([start.lat, start.lon], { icon: numIcon("С", "start") }).addTo(layer);
    }
    for (const s of stops) {
      line.push([s.lat, s.lon]);
      const m = L.marker([s.lat, s.lon], { icon: numIcon(s.n, s.role) })
        .bindPopup(`<b>${s.n}. ${s.role === "pickup" ? "Забор" : "Доставка"}</b><br>${escapeHtml(s.address)}`)
        .on("click", () => onSelect(s.key))
        .addTo(layer);
      markersRef.current.set(s.key, m);
    }
    if (end) {
      line.push([end.lat, end.lon]);
      L.marker([end.lat, end.lon], { icon: numIcon("Ф", "start") }).addTo(layer);
    }
    if (line.length > 1) {
      L.polyline(line, { color: "#53bb01", weight: 4, opacity: 0.85 }).addTo(layer);
    }
    if (line.length) {
      map.fitBounds(L.latLngBounds(line), { padding: [30, 30], maxZoom: 16 });
    }
    setTimeout(() => map.invalidateSize(), 50);
  }, [stops, start, end, onSelect]);

  useEffect(() => {
    if (!selected) return;
    const m = markersRef.current.get(selected);
    if (m && mapRef.current) {
      mapRef.current.panTo(m.getLatLng());
      m.openPopup();
    }
  }, [selected]);

  return <div ref={elRef} className="h-[340px] w-full overflow-hidden rounded-xl bg-[#0c0e12] md:h-[480px]" />;
}

function escapeHtml(s: string) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
}
