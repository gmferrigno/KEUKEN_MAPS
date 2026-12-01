import type { IFDeliverie, IFDeliveryClient, IFVisit } from '@repo/api-contracts/firebase';
import { indexToColor, splitTrajectoryBatches } from '@repo/map-core';
import moment, { type Moment } from 'moment';
import { routeThreshold } from '../constants/config.constants';
import type { IClient } from '../types/sellerObserver/clients.types';
import type { IGps, IOrder, IRoute, ISeller } from '../types/sellerObserver/sellers.types';
import {
  buildDriverTimelineForPdf,
  buildSellerTimelineForPdf,
  resolveExportTimeWindow,
} from './buildTimelineForPdf';
import {
  captureRouteMapOffscreen,
  exportBulkRoutePdf,
  exportRoutePdf,
  getRouteTimeRangeFromRoutes,
  resolveDriverRouteStatusLabel,
  resolveSellerRouteStatusLabel,
  type IExportRoutePdfParams,
  type IPdfMapOverlays,
} from './exportRoutePdf';
import { deliveryClientKey } from '../../store/slices/driverObserver/clientsSlice';

type NestedRoutes = Record<string, IRoute[]> | null | undefined;

export const flattenNestedRoutes = (routes: NestedRoutes): IRoute[] => {
  if (!routes) return [];
  return Object.values(routes).flat();
};

export const collectRouteLatLngs = (routes: NestedRoutes): [number, number][] => {
  return flattenNestedRoutes(routes)
    .map((r) => [Number(r.lat), Number(r.lon)] as [number, number])
    .filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng));
};

export const hasExportableRoute = (routes: NestedRoutes): boolean =>
  collectRouteLatLngs(routes).length > 0;

const buildRouteBatches = (
  routes: NestedRoutes,
  kind: 'seller' | 'driver'
): Array<{ points: [number, number][]; dashed?: boolean }> => {
  if (!routes) return [];
  const batches: Array<{ points: [number, number][]; dashed?: boolean }> = [];

  for (const phoneRoutes of Object.values(routes)) {
    if (!phoneRoutes?.length) continue;
    const orderTypeFilter =
      kind === 'seller'
        ? -2
        : phoneRoutes.some((r) => r.orderType === -2)
          ? -2
          : null;

    const split = splitTrajectoryBatches(phoneRoutes, routeThreshold, orderTypeFilter);
    for (const batch of split) {
      if (batch.points.length < 2) continue;
      batches.push({
        points: batch.points,
        dashed: batch.type === 'unfaithful',
      });
    }
  }

  return batches;
};

export interface IAssembleSellerPdfInput {
  sellerId: number;
  sellerName?: string | null;
  sellerMeta?: Pick<ISeller, 'close_date' | 'state' | 'color' | 'sellerName'> | null;
  color?: string | null;
  routes: NestedRoutes;
  orders: IOrder[];
  clients: IClient[];
  clientsBySeller: Record<number, IClient[]>;
  /** GPS connect/disconnect events from seller timeline */
  gpsEvents?: IGps[];
  date?: string | Date | Moment | null;
  overlayStart?: Moment | null;
  overlayEnd?: Moment | null;
  overlayVisible?: boolean;
}

export interface IAssembleDriverPdfInput {
  driverId: number;
  driverName?: string | null;
  color?: string | null;
  routes: NestedRoutes;
  deliveries: IFDeliverie[];
  clientIdsByDeliveryId: Record<number, Array<string | number>>;
  clientByDeliveryKey: Record<string, IFDeliveryClient>;
  visitByKey: Record<string, IFVisit>;
  visitsByDeliveryId: Record<number, IFVisit[]>;
  date?: string | Date | Moment | null;
  overlayStart?: Moment | null;
  overlayEnd?: Moment | null;
  overlayVisible?: boolean;
}

export const assembleSellerRoutePdfParams = async (
  input: IAssembleSellerPdfInput
): Promise<IExportRoutePdfParams> => {
  const points = collectRouteLatLngs(input.routes);
  if (!points.length) {
    throw new Error('El vendedor no posee ruta para exportar');
  }

  const routeColor = input.color || input.sellerMeta?.color || indexToColor(input.sellerId);
  const routeRange = getRouteTimeRangeFromRoutes(input.routes);
  const { startLabel, endLabel } = resolveExportTimeWindow({
    overlayStart: input.overlayStart ?? null,
    overlayEnd: input.overlayEnd ?? null,
    overlayVisible: Boolean(input.overlayVisible),
    routeStart: routeRange.start,
    routeEnd: routeRange.end,
  });

  const { timeline, markers } = buildSellerTimelineForPdf(
    input.orders,
    input.clients,
    input.clientsBySeller,
    input.sellerId,
    input.gpsEvents ?? []
  );

  const startPt = points[0];
  const endPt = points[points.length - 1];
  const overlays: IPdfMapOverlays = {
    pdvMarkers: markers,
    startPoint: startPt ? { lat: startPt[0], lng: startPt[1], color: routeColor } : null,
    actor: endPt
      ? {
          lat: endPt[0],
          lng: endPt[1],
          color: routeColor,
          label: String(input.sellerId),
          kind: 'seller',
        }
      : null,
  };

  const mapImageDataUrl = await captureRouteMapOffscreen({
    fitPoints: points,
    batches: buildRouteBatches(input.routes, 'seller'),
    color: routeColor,
    overlays,
  });

  const sellerLabel =
    input.sellerMeta?.sellerName || input.sellerName || `Vendedor ${input.sellerId}`;
  const dateMoment = input.date ? moment(input.date) : moment();

  return {
    title: `${sellerLabel} #${input.sellerId}`,
    roleLabel: 'Vendedor',
    startTime: startLabel,
    endTime: endLabel,
    dateLabel: dateMoment.isValid() ? dateMoment.format('DD/MM/YYYY') : undefined,
    routeStatusLabel: resolveSellerRouteStatusLabel(input.sellerMeta),
    exportTimeLabel: moment().format('DD/MM/YYYY HH:mm:ss'),
    mapImageDataUrl,
    timeline,
    fileName: `ruta_vendedor_${input.sellerId}_${dateMoment.format('YYYYMMDD')}`,
  };
};

export const assembleDriverRoutePdfParams = async (
  input: IAssembleDriverPdfInput
): Promise<IExportRoutePdfParams> => {
  const points = collectRouteLatLngs(input.routes);
  if (!points.length) {
    throw new Error('El chofer no posee ruta para exportar');
  }

  const routeColor = input.color || indexToColor(input.driverId);
  const routeRange = getRouteTimeRangeFromRoutes(input.routes);
  const { startLabel, endLabel } = resolveExportTimeWindow({
    overlayStart: input.overlayStart ?? null,
    overlayEnd: input.overlayEnd ?? null,
    overlayVisible: Boolean(input.overlayVisible),
    routeStart: routeRange.start,
    routeEnd: routeRange.end,
  });

  const clientsForPdf = input.deliveries.flatMap((delivery) => {
    const ids = input.clientIdsByDeliveryId[delivery.id] || [];
    return ids
      .map((clientId) => input.clientByDeliveryKey[deliveryClientKey(delivery.id, clientId)])
      .filter(Boolean)
      .map((client) => ({ ...client!, deliveryId: delivery.id }));
  });

  const { timeline, markers } = buildDriverTimelineForPdf(
    clientsForPdf,
    input.visitByKey,
    input.visitsByDeliveryId
  );

  const startPt = points[0];
  const endPt = points[points.length - 1];
  const overlays: IPdfMapOverlays = {
    pdvMarkers: markers,
    startPoint: startPt ? { lat: startPt[0], lng: startPt[1], color: routeColor } : null,
    actor: endPt
      ? {
          lat: endPt[0],
          lng: endPt[1],
          color: routeColor,
          label: String(input.driverId),
          kind: 'driver',
        }
      : null,
  };

  const mapImageDataUrl = await captureRouteMapOffscreen({
    fitPoints: points,
    batches: buildRouteBatches(input.routes, 'driver'),
    color: routeColor,
    overlays,
  });

  const deliveryIds = input.deliveries
    .map((d) => d.id)
    .filter((id): id is number => id != null);
  const dateMoment = input.date ? moment(input.date) : moment();

  return {
    title: `${input.driverName || 'Chofer'} #${input.driverId}`,
    roleLabel: 'Repartidor',
    startTime: startLabel,
    endTime: endLabel,
    dateLabel: dateMoment.isValid() ? dateMoment.format('DD/MM/YYYY') : undefined,
    routeStatusLabel: resolveDriverRouteStatusLabel(input.deliveries),
    deliveryIds,
    exportTimeLabel: moment().format('DD/MM/YYYY HH:mm:ss'),
    mapImageDataUrl,
    timeline,
    fileName: `ruta_chofer_${input.driverId}_${dateMoment.format('YYYYMMDD')}`,
  };
};

export type BulkExportProgress = {
  current: number;
  total: number;
  label: string;
};

export type BulkExportOptions = {
  onProgress?: (progress: BulkExportProgress) => void;
  signal?: AbortSignal;
};

const assertNotAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) {
    throw new DOMException('Exportación cancelada', 'AbortError');
  }
};

export const exportSellerRoutePdf = async (input: IAssembleSellerPdfInput): Promise<void> => {
  const params = await assembleSellerRoutePdfParams(input);
  await exportRoutePdf(params);
};

export const exportDriverRoutePdf = async (input: IAssembleDriverPdfInput): Promise<void> => {
  const params = await assembleDriverRoutePdfParams(input);
  await exportRoutePdf(params);
};

export const exportAllSellersRoutePdf = async (
  sellers: Array<{
    sellerId: number;
    sellerName?: string | null;
    sellerMeta?: IAssembleSellerPdfInput['sellerMeta'];
    color?: string | null;
    routes: NestedRoutes;
    orders: IOrder[];
    clients: IClient[];
    gpsEvents?: IAssembleSellerPdfInput['gpsEvents'];
  }>,
  shared: {
    clientsBySeller: Record<number, IClient[]>;
    date?: string | Date | Moment | null;
  },
  options?: BulkExportOptions
): Promise<{ exported: number; skipped: number }> => {
  const withRoute = sellers.filter((s) => hasExportableRoute(s.routes));
  if (!withRoute.length) {
    throw new Error('Ningún vendedor tiene ruta para exportar en este día');
  }

  const sections: IExportRoutePdfParams[] = [];
  let skipped = sellers.length - withRoute.length;

  for (let i = 0; i < withRoute.length; i++) {
    assertNotAborted(options?.signal);
    const seller = withRoute[i];
    const label = seller.sellerName || seller.sellerMeta?.sellerName || `Vendedor ${seller.sellerId}`;
    options?.onProgress?.({
      current: i + 1,
      total: withRoute.length,
      label: String(label),
    });

    try {
      const params = await assembleSellerRoutePdfParams({
        ...seller,
        clientsBySeller: shared.clientsBySeller,
        date: shared.date,
        overlayVisible: false,
      });
      sections.push(params);
    } catch {
      skipped += 1;
    }
  }

  if (!sections.length) {
    throw new Error('No se pudo generar ningún PDF de vendedores');
  }

  assertNotAborted(options?.signal);
  const dateMoment = shared.date ? moment(shared.date) : moment();
  await exportBulkRoutePdf(
    sections,
    `rutas_vendedores_${dateMoment.format('YYYYMMDD')}_${sections.length}`
  );

  return { exported: sections.length, skipped };
};

export const exportAllDriversRoutePdf = async (
  drivers: Array<{
    driverId: number;
    driverName?: string | null;
    color?: string | null;
    routes: NestedRoutes;
    deliveries: IFDeliverie[];
  }>,
  shared: {
    clientIdsByDeliveryId: Record<number, Array<string | number>>;
    clientByDeliveryKey: Record<string, IFDeliveryClient>;
    visitByKey: Record<string, IFVisit>;
    visitsByDeliveryId: Record<number, IFVisit[]>;
    date?: string | Date | Moment | null;
  },
  options?: BulkExportOptions
): Promise<{ exported: number; skipped: number }> => {
  const withRoute = drivers.filter((d) => hasExportableRoute(d.routes));
  if (!withRoute.length) {
    throw new Error('Ningún chofer tiene ruta para exportar en este día');
  }

  const sections: IExportRoutePdfParams[] = [];
  let skipped = drivers.length - withRoute.length;

  for (let i = 0; i < withRoute.length; i++) {
    assertNotAborted(options?.signal);
    const driver = withRoute[i];
    options?.onProgress?.({
      current: i + 1,
      total: withRoute.length,
      label: driver.driverName || `Chofer ${driver.driverId}`,
    });

    try {
      const params = await assembleDriverRoutePdfParams({
        ...driver,
        clientIdsByDeliveryId: shared.clientIdsByDeliveryId,
        clientByDeliveryKey: shared.clientByDeliveryKey,
        visitByKey: shared.visitByKey,
        visitsByDeliveryId: shared.visitsByDeliveryId,
        date: shared.date,
        overlayVisible: false,
      });
      sections.push(params);
    } catch {
      skipped += 1;
    }
  }

  if (!sections.length) {
    throw new Error('No se pudo generar ningún PDF de choferes');
  }

  assertNotAborted(options?.signal);
  const dateMoment = shared.date ? moment(shared.date) : moment();
  await exportBulkRoutePdf(
    sections,
    `rutas_choferes_${dateMoment.format('YYYYMMDD')}_${sections.length}`
  );

  return { exported: sections.length, skipped };
};
