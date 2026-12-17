import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import type { GeoJsonFeatureCollection, RiskComputation } from "../types";
import { riskColor } from "../risk";

interface RiskMapProps {
  geojson: GeoJsonFeatureCollection;
  computations: Record<string, RiskComputation>;
  selectedId: string;
  onPointAnalyze: (lat: number, lng: number) => void;
  location: [number, number];
}

export default function RiskMap({ geojson, computations, selectedId, onPointAnalyze, location }: RiskMapProps) {
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.GeoJSON | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const bounds = useMemo(() => {
    const coordinates = geojson.features.flatMap((feature) => feature.geometry.coordinates[0]);
    return L.latLngBounds(coordinates.map(([lng, lat]) => [lat, lng]));
  }, [geojson]);

  useEffect(() => {
    if (mapRef.current) return;

    if (!containerRef.current) return;
    const map = L.map(containerRef.current, {
      zoomControl: true,
      attributionControl: true,
    });

    const street = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "© OpenStreetMap contributors",
      maxZoom: 18,
    });
    const imagery = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
      attribution: "Tiles &copy; Esri, Maxar, Earthstar Geographics, and the GIS User Community",
      maxZoom: 19,
    }).addTo(map);
    const layersControl = L.control.layers({ Satellite: imagery, "Street map": street }, undefined, { position: "bottomleft" }).addTo(map);
    const radarAbort = new AbortController();
    const addSatelliteRain = async () => {
      try {
        const url = "https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi?SERVICE=WMS&REQUEST=GetCapabilities&VERSION=1.1.1";
        const response = await fetch(url, { signal: AbortSignal.any([radarAbort.signal, AbortSignal.timeout(10000)]) });
        if (!response.ok) return;
        const xml = new DOMParser().parseFromString(await response.text(), "text/xml");
        const layer = [...xml.getElementsByTagName("Layer")].find(item => item.getElementsByTagName("Name")[0]?.textContent === "IMERG_Precipitation_Rate_30min");
        if (!layer || radarAbort.signal.aborted) return;
        const timeExtent = [...layer.getElementsByTagName("Extent")].find(item => item.getAttribute("name")?.toLowerCase() === "time");
        const defaultTime = timeExtent?.getAttribute("default");
        const rangeEnd = timeExtent?.textContent?.trim().split("/")[1];
        let timestamp = defaultTime || rangeEnd;
        if (timestamp && timestamp.includes("/")) {
          const parts = timestamp.split("/");
          timestamp = parts[parts.length - 1];
        }
        if (!timestamp || timestamp.startsWith("P")) {
          const available = new Date(Date.now() - 6 * 60 * 60 * 1000);
          available.setUTCMinutes(Math.floor(available.getUTCMinutes() / 30) * 30, 0, 0);
          timestamp = available.toISOString();
        }
        const satellite = L.tileLayer.wms("https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi", {
          layers: "IMERG_Precipitation_Rate_30min", format: "image/png", transparent: true,
          version: "1.1.1", time: timestamp, opacity: 0.7, attribution: '<a href="https://gpm.nasa.gov/data/imerg" target="_blank" rel="noreferrer">NASA GPM IMERG satellite rainfall</a>',
        } as L.WMSOptions & { time: string });
        layersControl.addOverlay(satellite, `Satellite rainfall · NASA IMERG · ${new Date(timestamp).toLocaleString()}`);
      } catch { /* GIBS service or coverage can be unavailable; keep the map usable. */ }
    };
    const addRainRadar = async () => {
      try {
        const response = await fetch("https://api.rainviewer.com/public/weather-maps.json", { signal: AbortSignal.any([radarAbort.signal, AbortSignal.timeout(8000)]) });
        if (!response.ok) return;
        const metadata = await response.json();
        const frame = metadata.radar?.past?.at(-1);
        if (!frame?.path || radarAbort.signal.aborted) return;
        const radar = L.tileLayer(`${metadata.host}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`, {
          opacity: 0.68,
          maxNativeZoom: 7,
          maxZoom: 19,
          attribution: '<a href="https://www.rainviewer.com/" target="_blank" rel="noreferrer">Weather radar © RainViewer</a>',
        });
        layersControl.addOverlay(radar, "Recent rain radar · RainViewer");
        radar.addTo(map);
      } catch { /* Radar coverage/network failure must not block core mapping. */ }
    };
    void addSatelliteRain();
    void addRainRadar();
    map.zoomControl.setPosition("bottomright");
    L.control.scale({ position: "bottomleft" }).addTo(map);
    const resizeObserver = new ResizeObserver(() => map.invalidateSize());
    resizeObserver.observe(containerRef.current);

    map.fitBounds(bounds, { padding: [24, 24] });
    map.on("click", (event) => onPointAnalyze(event.latlng.lat, event.latlng.lng));
    mapRef.current = map;

    return () => {
      resizeObserver.disconnect();
      radarAbort.abort();
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, [bounds, onPointAnalyze]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markerRef.current?.remove();
    markerRef.current = L.circleMarker(location, { radius: 8, color: "#ffffff", weight: 3, fillColor: "#a8d58a", fillOpacity: 1, interactive: false }).addTo(map);
    map.setView(location, Math.max(map.getZoom(), 7), { animate: false });
  }, [location]);

  useEffect(() => {
    if (!mapRef.current) return;
    if (layerRef.current) {
      layerRef.current.removeFrom(mapRef.current);
    }

    layerRef.current = L.geoJSON(geojson as GeoJSON.FeatureCollection, {
      style: (feature) => {
        const id = String(feature?.properties?.id);
        const computation = computations[id];
        const isSelected = id === selectedId;
        return {
          color: isSelected ? "#d4efb2" : "#ffffff",
          weight: isSelected ? 2.5 : 1,
          dashArray: isSelected ? "5 5" : undefined,
          bubblingMouseEvents: false,
          fillColor: computation ? riskColor(computation.riskClass) : "#94a3b8",
          fillOpacity: isSelected ? 0.3 : 0.14,
        };
      },
      onEachFeature: (feature, layer) => {
        const id = String(feature.properties?.id);
        const computation = computations[id];
        layer.on("click", (event) => {
          L.DomEvent.stopPropagation(event);
          // Polygon clicks used to select only the saved Bengaluru snapshot. Route
          // them through point analysis too, so every map click requests data for
          // the actual clicked coordinates (including inside a displayed boundary).
          onPointAnalyze(event.latlng.lat, event.latlng.lng);
        });
        layer.bindTooltip(
          `<strong>${feature.properties?.name}</strong><br/>${computation?.riskClass ?? "Unknown"} - ${computation?.score ?? "--"}/100`,
          { sticky: true },
        );
      },
    }).addTo(mapRef.current);
  }, [geojson, computations, selectedId, onPointAnalyze]);

  return <div ref={containerRef} id="risk-map" className="risk-map" aria-label="Agricultural climate risk map for Karnataka and India point analysis" />;
}
