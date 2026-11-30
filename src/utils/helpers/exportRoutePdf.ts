import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import L, { type Map as LeafletMap, type LayerGroup } from 'leaflet';
import moment, { type Moment } from 'moment';

export interface IPdfTimelineStatusBadge {
  label: string;
  /** Hex fill for the PDF chip (e.g. #0b7731) */
  color: string;
}

export interface IRoutePdfTimelineItem {
  time: string;
  duration?: string;
  code: string;
  name: string;
  detail: string;
  visitedLabel?: string;
  /** Driver delivery/collection/rejection/reschedule badges */
  statusBadges?: IPdfTimelineStatusBadge[];
  /** e.g. "Rechazo parcial: $27.920,63" */
  rejectionDetail?: string;
  /** When the calendar day changes vs previous stop (e.g. "01/12/2026") */
  daySeparatorLabel?: string;
}

export interface IPdfMapPdvMarker {
  lat: number;
  lng: number;
  /** 1-based index matching the timeline row */
  index: number;
  /** Status color, same palette as map PDV icons */
  color: string;
  timeLabel?: string;
}

export interface IPdfMapActorMarker {
  lat: number;
  lng: number;
  color: string;
  /** Seller / driver id shown under the pin */
  label: string;
  kind: 'seller' | 'driver';
}

export interface IPdfMapStartMarker {
  lat: number;
  lng: number;
  color: string;
}

export interface IPdfMapOverlays {
  pdvMarkers?: IPdfMapPdvMarker[];
  actor?: IPdfMapActorMarker | null;
  startPoint?: IPdfMapStartMarker | null;
}

type RoutePointLike = { timestamp?: string | null };

export interface IExportRoutePdfParams {
  title: string;
  /** "Vendedor" | "Repartidor" */
  roleLabel?: string;
  startTime: string;
  /** Shown as "Última Coordenada" */
  endTime: string;
  dateLabel?: string;
  /** Route/delivery open vs finished */
  routeStatusLabel?: string;
  /** Driver delivery ids shown in header */
  deliveryIds?: number[];
  /** When the PDF was generated */
  exportTimeLabel?: string;
  mapImageDataUrl: string;
  timeline: IRoutePdfTimelineItem[];
  fileName?: string;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let cachedKeukenLogoPng: string | null | undefined;

const loadImageElement = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar el logo'));
    img.src = src;
  });

/** Rasterize public/icon.svg (Mapas Keuken logo) for jsPDF. */
export const loadKeukenLogoPngDataUrl = async (): Promise<string | null> => {
  if (cachedKeukenLogoPng !== undefined) return cachedKeukenLogoPng;

  try {
    const base = ((import.meta as any).env?.BASE_URL as string) || '/';
    const logoPath = `${base.endsWith('/') ? base : `${base}/`}icon.svg`;
    const res = await fetch(logoPath);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const svgText = await res.text();
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await loadImageElement(objectUrl);
      const size = 160;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas no disponible');
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(img, 0, 0, size, size);
      cachedKeukenLogoPng = canvas.toDataURL('image/png');
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    cachedKeukenLogoPng = null;
  }

  return cachedKeukenLogoPng;
};

export const formatRouteTime = (value: string | Date | Moment | null | undefined) => {
  if (!value) return '--:--:--';
  const m = moment(value);
  return m.isValid() ? m.format('HH:mm:ss') : '--:--:--';
};

export const getRouteTimeRangeFromRoutes = (
  routes: Record<string, RoutePointLike[]> | RoutePointLike[] | null | undefined
): { start: Moment | null; end: Moment | null } => {
  const points: RoutePointLike[] = Array.isArray(routes)
    ? routes
    : routes
      ? Object.values(routes).flat()
      : [];

  let start: Moment | null = null;
  let end: Moment | null = null;

  for (const point of points) {
    if (!point?.timestamp) continue;
    const m = moment(point.timestamp);
    if (!m.isValid()) continue;
    if (!start || m.isBefore(start)) start = m.clone();
    if (!end || m.isAfter(end)) end = m.clone();
  }

  return { start, end };
};

const collectOverlayPoints = (overlays: IPdfMapOverlays): [number, number][] => {
  const pts: [number, number][] = [];
  for (const m of overlays.pdvMarkers ?? []) {
    if (Number.isFinite(m.lat) && Number.isFinite(m.lng) && !(m.lat === 0 && m.lng === 0)) {
      pts.push([m.lat, m.lng]);
    }
  }
  if (overlays.actor && Number.isFinite(overlays.actor.lat) && Number.isFinite(overlays.actor.lng)) {
    pts.push([overlays.actor.lat, overlays.actor.lng]);
  }
  if (overlays.startPoint && Number.isFinite(overlays.startPoint.lat) && Number.isFinite(overlays.startPoint.lng)) {
    pts.push([overlays.startPoint.lat, overlays.startPoint.lng]);
  }
  return pts;
};

const isValidLatLng = (lat: number, lng: number) =>
  Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);

type PdfCircleMarker = L.CircleMarker & {
  options: L.CircleMarkerOptions & { pdfLabel?: string };
};

/**
 * CircleMarker that paints its index on the same Canvas renderer as the route.
 * That keeps PDV points aligned with the polyline inside html2canvas
 * (map uses preferCanvas: true).
 */
const createNumberedCircleMarker = (
  latlng: [number, number],
  options: L.CircleMarkerOptions,
  label: string
): L.CircleMarker => {
  const marker = L.circleMarker(latlng, {
    ...options,
    pdfLabel: label,
  } as L.CircleMarkerOptions) as PdfCircleMarker;

  const originalUpdatePath = (marker as any)._updatePath.bind(marker);
  (marker as any)._updatePath = function updatePathWithLabel(this: PdfCircleMarker) {
    originalUpdatePath();

    const renderer = this._renderer as any;
    if (!renderer?._drawing || !renderer._ctx || !(this as any)._point) return;
    if (typeof (this as any)._empty === 'function' && (this as any)._empty()) return;

    const labelText = this.options.pdfLabel || '';
    if (!labelText) return;

    const ctx = renderer._ctx as CanvasRenderingContext2D;
    const p = (this as any)._point as { x: number; y: number };
    const fontSize = labelText.length > 2 ? 8 : labelText.length > 1 ? 9 : 10;

    ctx.save();
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2;
    ctx.font = `bold ${fontSize}px Helvetica, Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Light outline so numbers stay readable on light fills (yellow status)
    ctx.strokeText(labelText, p.x, p.y);
    ctx.fillText(labelText, p.x, p.y);
    ctx.restore();
  };

  return marker;
};

/**
 * Temporary vector markers on the map's default Canvas renderer (same as route).
 */
const addPdfVectorOverlays = (map: LeafletMap, overlays: IPdfMapOverlays): LayerGroup => {
  const group = L.layerGroup().addTo(map);

  if (overlays.startPoint && isValidLatLng(overlays.startPoint.lat, overlays.startPoint.lng)) {
    L.circleMarker([overlays.startPoint.lat, overlays.startPoint.lng], {
      radius: 10,
      color: overlays.startPoint.color,
      weight: 2.5,
      dashArray: '4 3',
      fillColor: overlays.startPoint.color,
      fillOpacity: 0.3,
      opacity: 1,
      interactive: false,
    }).addTo(group);
  }

  for (const marker of overlays.pdvMarkers ?? []) {
    if (!isValidLatLng(marker.lat, marker.lng)) continue;
    createNumberedCircleMarker(
      [marker.lat, marker.lng],
      {
        radius: 9,
        color: '#ffffff',
        weight: 2,
        fillColor: marker.color || '#0b7731',
        fillOpacity: 1,
        opacity: 1,
        interactive: false,
      },
      String(marker.index)
    ).addTo(group);
  }

  if (overlays.actor && isValidLatLng(overlays.actor.lat, overlays.actor.lng)) {
    createNumberedCircleMarker(
      [overlays.actor.lat, overlays.actor.lng],
      {
        radius: 13,
        color: '#ffffff',
        weight: 3,
        fillColor: overlays.actor.color,
        fillOpacity: 1,
        opacity: 1,
        interactive: false,
      },
      overlays.actor.label
    ).addTo(group);
  }

  return group;
};

/**
 * Captures tiles + route + numbered PDV points.
 * Points are drawn by Leaflet Canvas (same renderer as the route) so coordinates match.
 */
export const captureLeafletMapImage = async (
  map: LeafletMap | null | undefined,
  fitPoints?: [number, number][],
  overlays: IPdfMapOverlays | IPdfMapPdvMarker[] = {}
): Promise<string> => {
  if (!map) {
    throw new Error('El mapa no está disponible para exportar');
  }

  const normalized: IPdfMapOverlays = Array.isArray(overlays)
    ? { pdvMarkers: overlays }
    : overlays;

  const boundsPoints: [number, number][] = [
    ...(fitPoints || []),
    ...collectOverlayPoints(normalized),
  ];

  if (boundsPoints.length > 0) {
    try {
      map.fitBounds(boundsPoints as any, { padding: [48, 48], maxZoom: 15, animate: false });
    } catch {
      // Keep current view if fitBounds fails.
    }
  }

  map.invalidateSize(false);
  await wait(500);

  const container = map.getContainer();

  container.querySelectorAll('.leaflet-tile-pane img').forEach((img) => {
    const el = img as HTMLImageElement;
    if (!el.crossOrigin) {
      el.crossOrigin = 'anonymous';
    }
  });

  // Hide image/DivIcon markers; keep overlay pane (route + our canvas points).
  const panesToHide = [
    container.querySelector('.leaflet-marker-pane'),
    container.querySelector('.leaflet-tooltip-pane'),
    container.querySelector('.leaflet-shadow-pane'),
    container.querySelector('.leaflet-popup-pane'),
    container.querySelector('.leaflet-control-container'),
  ].filter(Boolean) as HTMLElement[];

  const prevVisibility = panesToHide.map((el) => el.style.visibility);
  panesToHide.forEach((el) => {
    el.style.visibility = 'hidden';
  });

  let tempGroup: LayerGroup | null = null;
  try {
    tempGroup = addPdfVectorOverlays(map, normalized);
    // Force a full vector redraw so numbered dots land on the shared canvas.
    map.invalidateSize(false);
    await wait(300);

    const canvas = await html2canvas(container, {
      useCORS: true,
      allowTaint: true,
      logging: false,
      backgroundColor: '#0b1c1f',
      scale: Math.min(2, window.devicePixelRatio || 1.5),
    });

    return canvas.toDataURL('image/jpeg', 0.9);
  } finally {
    if (tempGroup) {
      try {
        map.removeLayer(tempGroup);
      } catch {
        // ignore
      }
    }
    panesToHide.forEach((el, i) => {
      el.style.visibility = prevVisibility[i] ?? '';
    });
  }
};

export const exportRoutePdf = async (params: IExportRoutePdfParams): Promise<void> => {
  const {
    title,
    roleLabel,
    startTime,
    endTime,
    dateLabel,
    routeStatusLabel,
    deliveryIds,
    exportTimeLabel,
    mapImageDataUrl,
    timeline,
    fileName,
  } = params;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;
  const footerH = 10;
  const contentBottom = pageHeight - margin - footerH;
  const contentWidth = pageWidth - margin * 2;
  const exportLabel = exportTimeLabel || moment().format('DD/MM/YYYY HH:mm:ss');
  const role = roleLabel || 'Ruta';
  const brandLine = 'Exportado de Mapas Keuken';
  const logoDataUrl = await loadKeukenLogoPngDataUrl();

  const deliveryLabel =
    deliveryIds && deliveryIds.length > 0
      ? deliveryIds.length === 1
        ? `Reparto #${deliveryIds[0]}`
        : `Repartos: ${deliveryIds.map((id) => `#${id}`).join(', ')}`
      : null;

  const drawBrandMark = (x: number, yTop: number, logoMm = 7): number => {
    const textX = logoDataUrl ? x + logoMm + 2 : x;
    if (logoDataUrl) {
      try {
        doc.addImage(logoDataUrl, 'PNG', x, yTop - 1, logoMm, logoMm);
      } catch {
        // ignore logo draw failures
      }
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(13, 112, 130); // Keuken teal
    doc.text(brandLine, textX, yTop + logoMm * 0.55);
    doc.setTextColor(0);
    return yTop + logoMm + 2;
  };

  const drawFullHeader = (): number => {
    let hy = margin;
    // Brand above seller/driver name
    hy = drawBrandMark(margin, hy, 8);
    hy += 1.5;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(0);
    doc.text(title, margin, hy);
    hy += 5.5;

    // Status directly under the seller/driver name
    if (routeStatusLabel) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(13, 112, 130);
      doc.text(`Estado: ${routeStatusLabel}`, margin, hy);
      doc.setTextColor(0);
      hy += 5;
    }

    // Driver: reparto under the name as subtitle
    if (deliveryLabel) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(180, 120, 40);
      doc.text(deliveryLabel, margin, hy);
      doc.setTextColor(0);
      hy += 5;
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(80);
    doc.text(`Exportación de ruta y timeline — ${role}`, margin, hy);
    doc.setTextColor(0);
    hy += 5;

    doc.setFontSize(9);
    const metaBits = [
      dateLabel ? `Fecha: ${dateLabel}` : null,
      `Inicio: ${startTime}`,
      `Última Coordenada: ${endTime}`,
      `Exportado: ${exportLabel}`,
    ].filter(Boolean) as string[];

    const metaLines = doc.splitTextToSize(metaBits.join('   ·   '), contentWidth);
    doc.text(metaLines, margin, hy);
    hy += metaLines.length * 4.2 + 2;
    return hy;
  };

  /** Compact header on continuation pages so printed sheets stay identifiable. */
  const drawContinuationHeader = (): number => {
    let hy = margin;
    hy = drawBrandMark(margin, hy, 5.5);
    hy += 1;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(0);
    doc.text(title, margin, hy);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100);
    const rightBits = [role, routeStatusLabel, deliveryLabel].filter(Boolean).join(' · ');
    if (rightBits) {
      doc.text(rightBits, pageWidth - margin, hy, { align: 'right' });
    }
    hy += 4;
    doc.setDrawColor(210);
    doc.setLineWidth(0.2);
    doc.line(margin, hy, pageWidth - margin, hy);
    hy += 5;
    doc.setTextColor(0);
    return hy;
  };

  let y = drawFullHeader();

  const mapMaxHeight = 82;
  const props = (doc as any).getImageProperties?.(mapImageDataUrl);
  const imgWidth = contentWidth;
  const imgHeight = props?.height && props?.width
    ? Math.min(mapMaxHeight, (props.height * imgWidth) / props.width)
    : mapMaxHeight;

  doc.addImage(mapImageDataUrl, 'JPEG', margin, y, imgWidth, imgHeight);
  y += imgHeight + 7;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(0);
  doc.text('Timeline de clientes', margin, y);
  y += 5;

  doc.setDrawColor(200);
  doc.setLineWidth(0.2);
  doc.line(margin, y, pageWidth - margin, y);
  y += 5;

  const ensureSpace = (needed: number) => {
    if (y + needed > contentBottom) {
      doc.addPage();
      y = drawContinuationHeader();
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(0);
      doc.text('Timeline de clientes (cont.)', margin, y);
      y += 6;
    }
  };

  const hexToRgb = (hex: string): [number, number, number] => {
    const raw = hex.replace('#', '');
    const full = raw.length === 3
      ? raw.split('').map((c) => c + c).join('')
      : raw;
    const n = Number.parseInt(full, 16);
    if (!Number.isFinite(n)) return [100, 100, 100];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };

  const drawStatusBadges = (
    badges: IPdfTimelineStatusBadge[],
    startX: number,
    startY: number
  ): number => {
    let cx = startX;
    let cy = startY;
    const maxX = pageWidth - margin;
    const chipH = 4.2;
    const gap = 1.4;
    const chipTopOffset = 2.9; // rect starts above text baseline

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);

    for (const badge of badges) {
      const padX = 1.6;
      const textW = doc.getTextWidth(badge.label);
      const chipW = textW + padX * 2;

      if (cx + chipW > maxX && cx > startX) {
        cx = startX;
        cy += chipH + 1.8; // a bit more interline between wrapped badge rows
      }

      const [r, g, b] = hexToRgb(badge.color);
      doc.setFillColor(r, g, b);
      doc.roundedRect(cx, cy - chipTopOffset, chipW, chipH, 1, 1, 'F');
      doc.setTextColor(255, 255, 255);
      doc.text(badge.label, cx + padX, cy);
      cx += chipW + gap;
    }

    doc.setTextColor(0);
    // Next content sits one interline below the chip bottom (not far below)
    const chipBottom = cy - chipTopOffset + chipH;
    return chipBottom + 3.2;
  };

  if (timeline.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(120);
    doc.text('Sin eventos en el timeline para exportar.', margin, y);
    doc.setTextColor(0);
  } else {
    const drawDaySeparator = (dateLabel: string) => {
      ensureSpace(10);
      const midY = y + 1;
      doc.setDrawColor(200);
      doc.setLineWidth(0.25);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      const label = dateLabel.toUpperCase();
      const labelW = doc.getTextWidth(label);
      const gap = 3;
      const lineEndLeft = pageWidth / 2 - labelW / 2 - gap;
      const lineStartRight = pageWidth / 2 + labelW / 2 + gap;
      if (lineEndLeft > margin) {
        doc.line(margin, midY, lineEndLeft, midY);
      }
      if (lineStartRight < pageWidth - margin) {
        doc.line(lineStartRight, midY, pageWidth - margin, midY);
      }
      doc.setTextColor(13, 112, 130);
      doc.text(label, pageWidth / 2, midY + 1.1, { align: 'center' });
      doc.setTextColor(0);
      y += 7;
    };

    timeline.forEach((item, index) => {
      const badgeCount = item.statusBadges?.length ?? 0;
      ensureSpace(
        16 +
          (badgeCount > 0 ? 6 : 0) +
          (item.rejectionDetail ? 4 : 0) +
          (item.daySeparatorLabel ? 8 : 0)
      );

      if (item.daySeparatorLabel) {
        drawDaySeparator(item.daySeparatorLabel);
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(0);
      doc.text(`${index + 1}. ${item.time}`, margin, y);

      if (item.duration) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(100);
        doc.text(`  (${item.duration})`, margin + 22, y);
        doc.setTextColor(0);
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(180, 120, 40);
      doc.text(`#${item.code}`, margin + 55, y);
      doc.setTextColor(0);

      const nameX = margin + 75;
      const nameMax = pageWidth - margin - nameX;
      doc.setFont('helvetica', 'normal');
      const truncatedName = doc.splitTextToSize(item.name || '—', nameMax)[0] ?? '—';
      doc.text(truncatedName, nameX, y);
      y += 5; // space before status badges

      if (item.statusBadges && item.statusBadges.length > 0) {
        y = drawStatusBadges(item.statusBadges, margin + 4, y);
      }

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(60);
      const detailLine = [item.detail, item.visitedLabel].filter(Boolean).join('  ·  ');
      if (detailLine) {
        const detailLines = doc.splitTextToSize(detailLine, contentWidth - 8);
        doc.text(detailLines, margin + 4, y);
        y += detailLines.length * 3.4;
      }

      if (item.rejectionDetail) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(191, 17, 38);
        doc.text(item.rejectionDetail, margin + 4, y);
        y += 3.4;
      }

      doc.setTextColor(0);
      y += 1.2;

      doc.setDrawColor(230);
      doc.line(margin, y, pageWidth - margin, y);
      y += 2.8;
    });
  }

  const drawWatermark = () => {
    const supportsOpacity = Boolean((doc as any).GState);
    if (supportsOpacity) {
      doc.setGState(new (doc as any).GState({ opacity: 0.07 }));
    }

    if (logoDataUrl && supportsOpacity) {
      try {
        const wm = 52;
        doc.addImage(
          logoDataUrl,
          'PNG',
          (pageWidth - wm) / 2,
          (pageHeight - wm) / 2 - 12,
          wm,
          wm
        );
      } catch {
        // ignore
      }
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(40);
    // Without opacity API, use a very light teal so it stays readable as watermark
    doc.setTextColor(
      supportsOpacity ? 13 : 210,
      supportsOpacity ? 112 : 230,
      supportsOpacity ? 130 : 235
    );
    doc.text('MAPAS KEUKEN', pageWidth / 2, pageHeight / 2 + 28, {
      align: 'center',
      angle: 32,
    });

    if (supportsOpacity) {
      doc.setGState(new (doc as any).GState({ opacity: 1 }));
    }
    doc.setTextColor(0);
  };

  // Stamp watermark + footer on every page after content is complete.
  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page);
    drawWatermark();

    const footerY = pageHeight - 7;
    doc.setDrawColor(220);
    doc.setLineWidth(0.2);
    doc.line(margin, footerY - 3.5, pageWidth - margin, footerY - 3.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(110);
    doc.text(`Exportado: ${exportLabel}`, margin, footerY);

    const centerBits = ['Mapas Keuken', title, role].filter(Boolean).join(' · ');
    doc.text(centerBits, pageWidth / 2, footerY, { align: 'center' });

    doc.text(`Página ${page} de ${totalPages}`, pageWidth - margin, footerY, { align: 'right' });
    doc.setTextColor(0);
  }

  const safeName = (fileName || title || 'ruta')
    .replace(/[^\w\-.# ]+/g, '')
    .trim()
    .replace(/\s+/g, '_');
  doc.save(`${safeName || 'ruta'}.pdf`);
};

/** Seller route open/finished from close_date when available. */
export const resolveSellerRouteStatusLabel = (sellerLike?: {
  close_date?: string | null;
  state?: string | null;
} | null): string => {
  const close = sellerLike?.close_date?.toString().trim();
  if (close) {
    const m = moment(close);
    if (m.isValid()) return 'Finalizado';
    // Non-empty close_date without parseable date still means closed in some APIs
    if (close !== '0' && close.toLowerCase() !== 'null') return 'Finalizado';
  }
  const state = (sellerLike?.state || '').toString().trim().toUpperCase();
  if (state === 'CLOSED' || state === 'FINISHED' || state === 'FINALIZADO') return 'Finalizado';
  return 'Abierto';
};

/** Aggregate delivery statuses into Abierto / Finalizado. */
export const resolveDriverRouteStatusLabel = (
  deliveries: Array<{ status?: string | null }>
): string => {
  if (!deliveries.length) return 'Abierto';
  const normalized = deliveries.map((d) => (d.status || '').toString().trim().toUpperCase());
  const allDone = normalized.every(
    (s) => s === 'COMPLETED' || s === 'VISITED' || s === 'CANCELLED'
  );
  return allDone ? 'Finalizado' : 'Abierto';
};
