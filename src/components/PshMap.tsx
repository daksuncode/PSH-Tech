import { useEffect, useRef } from "react";
import maplibregl, { type GeoJSONSource, type Map as MlMap } from "maplibre-gl";
import {
  NO_DATA_COLOR, distanceM, formatSigned, rampFor, regionName, regionValue,
  type Bounds, type LatLon, type Period, type RegionProps, type Regions, type Source,
} from "../lib/psh";
import { locale, pick } from "../lib/i18n";

const S = pick({
  en: {
    boundaries: "Boundaries",
    imagery: "Imagery",
    noGsa: "No GSA data",
    hDay: "h/day",
    mapLabel: "Indonesia sunshine map",
  },
  id: {
    boundaries: "Batas wilayah",
    imagery: "Citra",
    noGsa: "Tidak ada data GSA",
    hDay: "jam/hari",
    mapLabel: "Peta sinar matahari Indonesia",
  },
});

// Free, keyless vector basemap built on OpenStreetMap data.
const BASEMAP = "https://tiles.openfreemap.org/styles/positron";
const INDONESIA_BOUNDS: [[number, number], [number, number]] = [[94, -11.5], [142, 7]];
// Keyless satellite imagery, for tracing roofs. ponytail: Esri's free tiles have usage terms; swap for a paid provider if traffic grows.
// blankTile=false: where Esri has no imagery at this zoom it 404s instead of sending a grey "Map data not yet
// available" tile, so MapLibre keeps showing the coarser parent tile.
const SATELLITE = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false";
const SOURCE = "regions";
const ROOF = "roof";
const HIGHLIGHT = "highlight";
const SUBDIV = "subdivisions";
const featureCollection = (f: GeoJSON.Feature | null): GeoJSON.FeatureCollection =>
  ({ type: "FeatureCollection", features: f ? [f] : [] });
// OpenFreeMap/OpenStreetMap credits come from the basemap style itself.
const link = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noreferrer">${text}</a>`;
const DATA_CREDITS = [
  `${link("https://power.larc.nasa.gov", "NASA POWER")}`,
  `${link("https://globalsolaratlas.info", "Global Solar Atlas 2.0")} © 2019 Solargis (CC BY 4.0)`,
  `${link("https://open-meteo.com", "Open-Meteo")} (CC BY 4.0), Himawari-9 JMA/JAXA, ECMWF SEAS5`,
  `${S.boundaries}: BPS via ${link("https://data.humdata.org/dataset/cod-ab-idn", "OCHA HDX")} / ${link("https://www.geoboundaries.org", "geoBoundaries")} (CC BY 3.0 IGO)`,
];
type Ring = [number, number][];

type Props = {
  regions: Regions | null;
  source: Source;
  period: Period;
  selectedId: number | null;
  /** `at` is the clicked point, which lies inside the region. */
  onSelect: (region: RegionProps, at: LatLon) => void;
  /** The selected kabupaten's kecamatan, drawn thin and clickable; the map shows no other kecamatan. */
  subdivisions: Regions | null;
  onSelectKec: (id: number, at: LatLon) => void;
  /** The selected kecamatan, outlined thick. */
  highlight: GeoJSON.Feature | null;
  /** Fly here whenever `key` changes. */
  focus?: { bounds: Bounds; key: string } | null;
  /** Px of the map's left (info panel) and right (chat) sides covered by floating panels; camera moves keep clear of them. */
  padLeft: number;
  padRight: number;
  /** Off = transparent fill; outlines and clicks stay. */
  showColors: boolean;
  /** Satellite imagery under the regions instead of the street basemap. */
  satellite: boolean;
  /** Draw mode: clicks add roof corners instead of selecting regions. */
  drawing: boolean;
  /** Where and how close to zoom in when drawing starts. */
  drawCenter: LatLon | null;
  drawZoom: number;
  roof: Ring | null;
  onDrawn: (ring: Ring) => void;
  onCancelDraw: () => void;
};

type Expr = maplibregl.ExpressionSpecification;

/** Same maths as regionValue() in lib/psh.ts, as a MapLibre expression. */
function valueExpr(source: Source, period: Period): Expr {
  const nasa: Expr = ["get", `p${period}`];
  const gsa: Expr = period === 0
    ? ["get", "g0"]
    : ["*", ["get", "g0"], ["/", ["get", `v${period}`], ["get", "v0"]]];
  return source === "nasa" ? nasa : source === "gsa" ? gsa : ["-", gsa, nasa];
}

function fillColor(source: Source, period: Period): Expr {
  const color = [
    "interpolate", ["linear"], valueExpr(source, period),
    ...rampFor(source).flat(),
  ] as Expr;
  return source === "nasa" ? color : ["case", ["has", "g0"], color, NO_DATA_COLOR];
}

function formatValue(v: number | null, source: Source): string {
  if (v === null) return S.noGsa;
  return `${source === "diff" ? formatSigned(v) : v.toFixed(2)} ${S.hDay}`;
}

const whenState = (key: string): maplibregl.ExpressionSpecification =>
  ["case", ["boolean", ["feature-state", key], false], 1, 0];

// Colours fade when zoomed in, so streets and buildings show through for drawing a roof.
const FILL_OPACITY: Expr = ["interpolate", ["linear"], ["zoom"], 12, 0.85, 16, 0.15];
// White borders separate coloured regions; without colours they need to be dark enough to see.
const lineColor = (showColors: boolean) => (showColors ? "#ffffff" : "#8a8780");

/** 12×8 px tile that reads as PV cells: dark blue with light gaps. */
function pvPattern() {
  const [w, h] = [12, 8];
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      data.set(x === 0 || y === 0 ? [214, 224, 238, 240] : [28, 56, 96, 230], (y * w + x) * 4);
    }
  }
  return { width: w, height: h, data };
}

const fmtLength = (m: number) =>
  m >= 1000
    ? `${(m / 1000).toLocaleString(locale, { maximumFractionDigits: 2 })} km`
    : `${m.toLocaleString(locale, { maximumFractionDigits: m < 10 ? 1 : 0 })} m`;

/**
 * Finished roof as a polygon; a roof in progress as its path (to the cursor)
 * and corners. Either way each edge gets a length label at its midpoint.
 */
function roofData(ring: Ring, closed: boolean, cursor?: [number, number]): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  const path = closed ? (ring.length >= 3 ? [...ring, ring[0]] : []) : cursor ? [...ring, cursor] : ring;
  if (closed && path.length) {
    features.push({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [path] } });
  } else {
    if (path.length >= 2) features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: path } });
    for (const p of ring) features.push({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: p } });
  }
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const m = distanceM(a, b);
    if (m < 0.1) continue;
    features.push({
      type: "Feature",
      properties: { label: fmtLength(m) },
      geometry: { type: "Point", coordinates: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] },
    });
  }
  return { type: "FeatureCollection", features };
}

export default function PshMap({
  regions, source, period, selectedId, onSelect, subdivisions, onSelectKec, highlight, focus, padLeft, padRight, showColors, satellite, drawing, drawCenter, drawZoom, roof, onDrawn,
  onCancelDraw,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const onSelectRef = useRef(onSelect);
  const viewRef = useRef({ source, period, showColors, satellite });
  const selectedRef = useRef<number | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const drawRef = useRef({ on: drawing, ring: [] as Ring, roof, onDrawn, onCancelDraw });
  onSelectRef.current = onSelect;
  const highlightRef = useRef(highlight);
  highlightRef.current = highlight;
  const subdivRef = useRef(subdivisions);
  subdivRef.current = subdivisions;
  const onSelectKecRef = useRef(onSelectKec);
  onSelectKecRef.current = onSelectKec;
  viewRef.current = { source, period, showColors, satellite };
  Object.assign(drawRef.current, { on: drawing, roof, onDrawn, onCancelDraw });

  // Create the map once.
  useEffect(() => {
    if (!container.current) return;
    const map = new maplibregl.Map({
      container: container.current,
      style: BASEMAP,
      // The data credits live in the map's (i) attribution; the panel prints them only in the PDF report.
      attributionControl: { compact: true, customAttribution: DATA_CREDITS },
    });
    // Panel padding first, so the opening view fits Indonesia between the panels rather than under them.
    map.setPadding({ top: 0, bottom: 0, left: padLeft, right: padRight });
    map.fitBounds(INDONESIA_BOUNDS, { padding: 16, animate: false });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

    const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 8 });
    popupRef.current = popup;
    let hovered: number | string | undefined;
    const setHover = (id: number | string | undefined) => {
      if (hovered !== undefined) map.setFeatureState({ source: SOURCE, id: hovered }, { hover: false });
      hovered = id;
      if (id !== undefined) map.setFeatureState({ source: SOURCE, id }, { hover: true });
    };

    // Inside the selected kabupaten the pointer is over one of its kecamatan; that one wins for hover and click.
    const kecAt = (point: maplibregl.PointLike) => map.queryRenderedFeatures(point, { layers: ["kec-fill"] })[0];

    map.on("mousemove", "regions-fill", (e) => {
      const f = e.features?.[0];
      if (!f || drawRef.current.on) return;
      map.getCanvas().style.cursor = "pointer";
      setHover(f.id);
      const p = (kecAt(e.point) ?? f).properties as RegionProps;
      const { source, period } = viewRef.current;
      // Built from DOM nodes: region names come from data, not trusted HTML.
      const content = document.createElement("div");
      const name = document.createElement("div");
      name.textContent = regionName(p);
      const value = document.createElement("strong");
      value.textContent = formatValue(regionValue(p, source, period), source);
      content.append(name, value);
      popup.setLngLat(e.lngLat).setDOMContent(content).addTo(map);
    });
    map.on("mouseleave", "regions-fill", () => {
      if (!drawRef.current.on) map.getCanvas().style.cursor = "";
      setHover(undefined);
      popup.remove();
    });
    map.on("click", "regions-fill", (e) => {
      const f = e.features?.[0];
      if (!f || drawRef.current.on) return;
      const at = { lat: e.lngLat.lat, lon: e.lngLat.lng };
      const k = kecAt(e.point);
      if (k) onSelectKecRef.current((k.properties as RegionProps).id, at);
      else onSelectRef.current(f.properties as RegionProps, at);
    });

    // Roof drawing: click corners; click the first corner again, or double-click, to close.
    map.on("load", () => {
      // The (i) attribution opens expanded and would run over the legend; start it collapsed (MapLibre only adds this class once).
      container.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
      // Below the place names (and the region layers, which also go there), above the basemap fills.
      const firstLabel = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
      map.addSource("satellite", {
        type: "raster", tiles: [SATELLITE], tileSize: 256, maxzoom: 19,
        attribution: `${S.imagery} © Esri, Maxar, Earthstar Geographics`,
      });
      map.addLayer({
        id: "satellite", type: "raster", source: "satellite",
        layout: { visibility: viewRef.current.satellite ? "visible" : "none" },
      }, firstLabel);
      // The selected kabupaten's kecamatan: thin lines, plus an invisible fill so they can be hovered and clicked.
      map.addSource(SUBDIV, { type: "geojson", data: subdivRef.current ?? featureCollection(null) });
      map.addLayer({ id: "kec-fill", type: "fill", source: SUBDIV, paint: { "fill-opacity": 0 } });
      map.addLayer({ id: "kec-line", type: "line", source: SUBDIV, paint: { "line-color": "#1f1e1c", "line-width": 0.8, "line-opacity": 0.45 } });
      // Selected kecamatan: a dark line on a white casing, readable over any fill or the satellite.
      map.addSource(HIGHLIGHT, { type: "geojson", data: featureCollection(highlightRef.current) });
      map.addLayer({ id: "highlight-casing", type: "line", source: HIGHLIGHT, paint: { "line-color": "#ffffff", "line-width": 5 } });
      map.addLayer({ id: "highlight-line", type: "line", source: HIGHLIGHT, paint: { "line-color": "#1f1e1c", "line-width": 2.5 } });
      map.addImage("pv-cells", pvPattern());
      map.addSource(ROOF, { type: "geojson", data: roofData(drawRef.current.roof ?? [], true) });
      map.addLayer({ id: "roof-fill", type: "fill", source: ROOF, filter: ["==", "$type", "Polygon"], paint: { "fill-pattern": "pv-cells" } });
      map.addLayer({ id: "roof-line", type: "line", source: ROOF, paint: { "line-color": "#e2662d", "line-width": 2 } });
      map.addLayer({
        id: "roof-corners", type: "circle", source: ROOF, filter: ["all", ["==", "$type", "Point"], ["!has", "label"]],
        paint: { "circle-radius": 4, "circle-color": "#ffffff", "circle-stroke-color": "#e2662d", "circle-stroke-width": 2 },
      });
      map.addLayer({
        id: "roof-lengths", type: "symbol", source: ROOF, filter: ["has", "label"],
        layout: {
          "text-field": ["get", "label"],
          "text-font": ["Noto Sans Bold"],
          "text-size": 12,
          "text-allow-overlap": true,
          "text-ignore-placement": true,
        },
        paint: { "text-color": "#1f1e1c", "text-halo-color": "#ffffff", "text-halo-width": 1.5 },
      });
    });
    const setRoof = (data: GeoJSON.FeatureCollection) => (map.getSource(ROOF) as GeoJSONSource | undefined)?.setData(data);
    map.on("click", (e) => {
      const d = drawRef.current;
      if (!d.on) return;
      const first = d.ring[0];
      const last = d.ring[d.ring.length - 1];
      if (d.ring.length >= 3 && map.project(first).dist(e.point) < 10) {
        d.onDrawn([...d.ring]);
        return;
      }
      // The two clicks of a double-click land on the same spot; keep one corner.
      if (last && map.project(last).dist(e.point) < 4) return;
      d.ring.push([e.lngLat.lng, e.lngLat.lat]);
      setRoof(roofData(d.ring, false));
    });
    map.on("dblclick", () => {
      const d = drawRef.current;
      if (d.on && d.ring.length >= 3) d.onDrawn([...d.ring]);
    });
    map.on("mousemove", (e) => {
      const d = drawRef.current;
      if (d.on && d.ring.length) setRoof(roofData(d.ring, false, [e.lngLat.lng, e.lngLat.lat]));
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Add the region layers on first data, swap data on level change.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !regions) return;
    const apply = () => {
      const source = map.getSource(SOURCE) as GeoJSONSource | undefined;
      if (source) {
        // Feature ids restart at 0 per level, so stale hover/selection must go.
        map.removeFeatureState({ source: SOURCE });
        popupRef.current?.remove();
        selectedRef.current = null;
        source.setData(regions);
        return;
      }
      // Insert below the first symbol layer so place names stay readable.
      const firstLabel = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
      map.addSource(SOURCE, { type: "geojson", data: regions });
      map.addLayer({
        id: "regions-fill",
        type: "fill",
        source: SOURCE,
        paint: {
          "fill-color": fillColor(viewRef.current.source, viewRef.current.period),
          "fill-opacity": viewRef.current.showColors ? FILL_OPACITY : 0,
        },
      }, firstLabel);
      map.addLayer({
        id: "regions-line",
        type: "line",
        source: SOURCE,
        paint: {
          "line-color": lineColor(viewRef.current.showColors),
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.2, 10, 1],
          "line-opacity": ["interpolate", ["linear"], ["zoom"], 4, 0.35, 8, 0.8],
        },
      }, firstLabel);
      map.addLayer({
        id: "regions-hover",
        type: "line",
        source: SOURCE,
        paint: { "line-color": "#1f1e1c", "line-width": 1.2, "line-opacity": whenState("hover") },
      }, firstLabel);
      map.addLayer({
        id: "regions-selected",
        type: "line",
        source: SOURCE,
        paint: { "line-color": "#1f1e1c", "line-width": 2.5, "line-opacity": whenState("selected") },
      }, firstLabel);
    };
    if (map.isStyleLoaded()) apply();
    else map.once("load", apply);
  }, [regions]);

  // Recolour when the source or month changes.
  useEffect(() => {
    const map = mapRef.current;
    if (map?.getLayer("regions-fill")) {
      map.setPaintProperty("regions-fill", "fill-color", fillColor(source, period));
    }
    // Its text was computed for the previous source/month.
    popupRef.current?.remove();
  }, [source, period]);

  // Outline the selected region.
  useEffect(() => {
    const map = mapRef.current;
    if (!map?.getSource(SOURCE)) return;
    if (selectedRef.current !== null) {
      map.setFeatureState({ source: SOURCE, id: selectedRef.current }, { selected: false });
    }
    selectedRef.current = selectedId;
    if (selectedId !== null) map.setFeatureState({ source: SOURCE, id: selectedId }, { selected: true });
  }, [selectedId, regions]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map?.getLayer("regions-fill")) return;
    map.setPaintProperty("regions-fill", "fill-opacity", showColors ? FILL_OPACITY : 0);
    map.setPaintProperty("regions-line", "line-color", lineColor(showColors));
  }, [showColors]);

  useEffect(() => {
    if (mapRef.current?.getLayer("satellite")) {
      mapRef.current.setLayoutProperty("satellite", "visibility", satellite ? "visible" : "none");
    }
  }, [satellite]);

  // Enter/leave draw mode, and show the finished roof otherwise.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const setRoof = (data: GeoJSON.FeatureCollection) => (map.getSource(ROOF) as GeoJSONSource | undefined)?.setData(data);
    if (!drawing) {
      setRoof(roofData(roof ?? [], true));
      return;
    }
    drawRef.current.ring = [];
    setRoof(roofData([], false));
    popupRef.current?.remove();
    map.doubleClickZoom.disable();
    map.getCanvas().style.cursor = "crosshair";
    if (drawCenter && map.getZoom() < drawZoom - 2) map.flyTo({ center: [drawCenter.lon, drawCenter.lat], zoom: drawZoom });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && drawRef.current.onCancelDraw();
    addEventListener("keydown", onKey);
    return () => {
      removeEventListener("keydown", onKey);
      map.doubleClickZoom.enable();
      map.getCanvas().style.cursor = "";
    };
  }, [drawing, roof]);

  useEffect(() => {
    (mapRef.current?.getSource(HIGHLIGHT) as GeoJSONSource | undefined)?.setData(featureCollection(highlight));
  }, [highlight]);

  useEffect(() => {
    (mapRef.current?.getSource(SUBDIV) as GeoJSONSource | undefined)?.setData(subdivisions ?? featureCollection(null));
  }, [subdivisions]);

  // fitBounds/flyTo add this padding to their own, so regions land beside the panel, not under it.
  useEffect(() => {
    mapRef.current?.easeTo({ padding: { top: 0, bottom: 0, left: padLeft, right: padRight }, duration: 300 });
  }, [padLeft, padRight]);

  useEffect(() => {
    if (focus) mapRef.current?.fitBounds(focus.bounds, { padding: 60, maxZoom: 11, duration: 900 });
    // Keyed so re-choosing the same region flies back to it.
  }, [focus?.key]);

  return <div ref={container} className="map" aria-label={S.mapLabel} />;
}
