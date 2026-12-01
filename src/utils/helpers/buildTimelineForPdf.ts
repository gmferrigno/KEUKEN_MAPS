import moment, { type Moment } from 'moment';
import type { IFDeliveryClient, IFVisit } from '@repo/api-contracts/firebase';
import { clientToOrder, type IClient, type TClientStatus } from '../types/sellerObserver/clients.types';
import type { IGps, IOrder } from '../types/sellerObserver/sellers.types';
import { getClientType, shouldListClientInTimeline } from './clientStatus';
import {
  getDeliveryClientStatusBadges,
  getRejectionBadge,
  hasDeliveryClientRejection,
  isPartialDeliveryRejection,
  isTotalDeliveryRejection,
} from './deliveryClientStatus';
import { formatMinutes, formatMoney } from './formatters';
import {
  formatRouteTime,
  type IPdfMapPdvMarker,
  type IPdfTimelineStatusBadge,
  type IRoutePdfTimelineItem,
} from './exportRoutePdf';
import {
  matchesVisitClient,
  resolveVisitForClient,
} from '../../store/slices/driverObserver/visitsSlice';

const formatBatteryLabel = (value: string | null | undefined): string => {
  if (value == null || String(value).trim() === '') return '-%';
  const raw = String(value).trim();
  return raw.includes('%') ? raw : `${raw} %`;
};

const readAirplaneMode = (source: Record<string, unknown> | null | undefined): boolean | null => {
  if (!source) return null;
  const candidates = [
    source.airplane_mode,
    source.airplaneMode,
    source.is_airplane_mode,
    source.isAirplaneMode,
    source.flight_mode,
    source.flightMode,
  ];
  for (const value of candidates) {
    if (typeof value === 'boolean') return value;
    if (value === 1 || value === '1' || value === 'true') return true;
    if (value === 0 || value === '0' || value === 'false') return false;
  }
  return null;
};

const buildDeviceStatusLabels = (opts: {
  savingEnergyMode?: boolean | null;
  airplaneMode?: boolean | null;
  gpsOn?: boolean | null;
}): string[] => {
  const labels: string[] = [];
  if (opts.savingEnergyMode) labels.push('Modo ahorro de energía');
  if (opts.airplaneMode === true) labels.push('Modo avión ON');
  if (opts.airplaneMode === false) labels.push('Modo avión OFF');
  if (opts.gpsOn === true) labels.push('GPS prendido');
  if (opts.gpsOn === false) labels.push('GPS apagado');
  return labels;
};

const PDF_BADGE_COLOR_BY_CLASS: Record<string, string> = {
  'bg-status-success': '#0b7731',
  'bg-status-warning': '#b8860b',
  'bg-status-error': '#bf1126',
  'bg-[#777778]': '#666666',
  'bg-[#7C3AED]': '#7C3AED',
};

const toPdfStatusBadges = (client: IFDeliveryClient): IPdfTimelineStatusBadge[] => {
  const rejectionBadge = getRejectionBadge(client);
  const badges = [
    ...getDeliveryClientStatusBadges(client),
    ...(rejectionBadge ? [rejectionBadge] : []),
  ];
  return badges.map((badge) => ({
    label: badge.label,
    color: PDF_BADGE_COLOR_BY_CLASS[badge.className] ?? '#666666',
  }));
};

const toPdfRejectionDetail = (client: IFDeliveryClient): string | undefined => {
  if (!hasDeliveryClientRejection(client)) return undefined;
  const amount = Number(client.rejectedAmount) || 0;
  const label = isTotalDeliveryRejection(client)
    ? 'Rechazo total'
    : isPartialDeliveryRejection(client)
      ? 'Rechazo parcial'
      : 'Rechazo';
  return `${label}: $${formatMoney(amount)}`;
};

const CLIENT_STATUS_COLORS: Record<TClientStatus, string> = {
  VISITED: '#0b7731',
  NOSALE: '#e7c712',
  UNJUSTIFIED: '#e7c712',
  NOVISITED: '#bf1126',
  PENDING: '#777778',
  UNKOWN: '#777777',
};

const parseCoord = (value: unknown): number | null => {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return n;
};

const getVisitDayKey = (raw: string | Date | null | undefined) => {
  if (!raw) return null;
  const day = moment(raw);
  return day.isValid() ? day.format('YYYY-MM-DD') : null;
};

const getVisitDayLabel = (raw: string | Date | null | undefined) => {
  if (!raw) return null;
  const day = moment(raw);
  return day.isValid() ? day.format('DD/MM/YYYY') : null;
};

export interface IPdfTimelineBundle {
  timeline: IRoutePdfTimelineItem[];
  markers: IPdfMapPdvMarker[];
}

export const buildSellerTimelineForPdf = (
  orders: IOrder[],
  clients: IClient[],
  clientsBySeller: Record<number, IClient[]> | undefined,
  sellerId: number,
  gpsEvents: IGps[] = []
): IPdfTimelineBundle => {
  type SellerPdfEvent =
    | { kind: 'order'; order: IOrder; at: number }
    | { kind: 'gps'; gps: IGps; at: number };

  const orderEvents: SellerPdfEvent[] = orders.map((order) => ({
    kind: 'order' as const,
    order,
    at: order.t_created ? new Date(order.t_created).getTime() : Number.POSITIVE_INFINITY,
  }));
  const clientEvents: SellerPdfEvent[] = clients
    .filter(shouldListClientInTimeline)
    .map((client) => {
      const order = clientToOrder(client);
      return {
        kind: 'order' as const,
        order,
        at: order.t_created ? new Date(order.t_created).getTime() : Number.POSITIVE_INFINITY,
      };
    });
  const gpsTimelineEvents: SellerPdfEvent[] = (gpsEvents || []).map((gps) => ({
    kind: 'gps' as const,
    gps,
    at: gps.timestamp ? new Date(gps.timestamp).getTime() : Number.POSITIVE_INFINITY,
  }));

  const events = [...orderEvents, ...clientEvents, ...gpsTimelineEvents].sort(
    (a, b) => a.at - b.at
  );

  const timeline: IRoutePdfTimelineItem[] = [];
  const markers: IPdfMapPdvMarker[] = [];
  let previousDayKey: string | null = null;
  let stopIndex = 0;

  events.forEach((event) => {
    if (event.kind === 'gps') {
      const { gps } = event;
      const visitAt = gps.timestamp || null;
      const timeLabel = formatRouteTime(visitAt);
      const currentDayKey = getVisitDayKey(visitAt);
      const dayLabel = getVisitDayLabel(visitAt);
      const daySeparatorLabel =
        dayLabel && currentDayKey && previousDayKey && currentDayKey !== previousDayKey
          ? dayLabel
          : undefined;
      if (currentDayKey) previousDayKey = currentDayKey;

      timeline.push({
        kind: 'gps',
        time: timeLabel,
        code: 'GPS',
        name: gps.hasGps ? 'Conexión GPS establecida' : 'Conexión GPS interrumpida',
        detail: gps.hasGps ? 'Dispositivo con señal' : 'Dispositivo sin señal',
        batteryLabel: formatBatteryLabel(gps.battery),
        deviceStatusLabels: buildDeviceStatusLabels({ gpsOn: Boolean(gps.hasGps) }),
        daySeparatorLabel,
      });
      return;
    }

    const { order } = event;
    stopIndex += 1;
    const client =
      clientsBySeller?.[sellerId]?.find(
        (cl) => Number(cl.code) === Number(order.clientData?.code)
      ) ?? null;

    const visitAt = order.t_created || client?.visits?.[0]?.start || null;
    const timeLabel = formatRouteTime(visitAt);
    const hasSale = Boolean(order.total);
    const noSaleReason = !hasSale
      ? (order.noSaleReason?.trim() || 'Sin pedido')
      : undefined;
    const detail = hasSale ? `$${formatMoney(order.total)}` : '';

    const currentDayKey = getVisitDayKey(visitAt);
    const dayLabel = getVisitDayLabel(visitAt);
    const daySeparatorLabel =
      dayLabel && currentDayKey && previousDayKey && currentDayKey !== previousDayKey
        ? dayLabel
        : undefined;
    if (currentDayKey) previousDayKey = currentDayKey;

    const airplaneMode =
      order.airplane_mode ??
      readAirplaneMode(order as unknown as Record<string, unknown>);

    timeline.push({
      kind: 'stop',
      time: timeLabel,
      duration: formatMinutes(client?.totalMinutes ?? 0),
      code: String(order.clientData?.code ?? '—'),
      name: order.clientData?.name || 'Sin nombre',
      detail,
      noSaleReason,
      visitedLabel: client == null ? undefined : client.visited ? 'VISITADO' : 'NO VISITADO',
      batteryLabel: formatBatteryLabel(order.battery),
      deviceStatusLabels: buildDeviceStatusLabels({
        savingEnergyMode: Boolean(order.saving_energy_mode),
        airplaneMode,
      }),
      daySeparatorLabel,
    });

    // Same coords as map PDV pins (client.location only — not order GPS).
    const lat =
      parseCoord(client?.location?.latitude) ??
      parseCoord(order.clientData?.location?.latitude);
    const lng =
      parseCoord(client?.location?.longitude) ??
      parseCoord(order.clientData?.location?.longitude);

    if (lat != null && lng != null && !(lat === 0 && lng === 0)) {
      const status = client ? getClientType(client) : order.total ? 'VISITED' : order.noSaleReason ? 'NOSALE' : 'PENDING';
      markers.push({
        lat,
        lng,
        index: stopIndex,
        color: CLIENT_STATUS_COLORS[status] ?? '#0b7731',
        timeLabel: timeLabel !== '--:--:--' ? timeLabel : undefined,
      });
    }
  });

  return { timeline, markers };
};

const getClientVisitTime = (
  client: IFDeliveryClient,
  deliveryId: number,
  visitByKey: Record<string, IFVisit>
): string | null => {
  if (client.visitedAt) return client.visitedAt;
  return resolveVisitForClient(visitByKey, deliveryId, client)?.visitTime || null;
};

export const buildDriverTimelineForPdf = (
  clients: Array<IFDeliveryClient & { deliveryId: number }>,
  visitByKey: Record<string, IFVisit>,
  visitsByDeliveryId: Record<number, IFVisit[]>
): IPdfTimelineBundle => {
  const sorted = clients.slice().sort((a, b) => {
    const aTime = getClientVisitTime(a, a.deliveryId, visitByKey);
    const bTime = getClientVisitTime(b, b.deliveryId, visitByKey);

    if (aTime && bTime) {
      const diff = new Date(aTime).getTime() - new Date(bTime).getTime();
      if (diff !== 0) return diff;
    } else if (aTime && !bTime) return -1;
    else if (!aTime && bTime) return 1;

    if (Boolean(a.isProcessed) !== Boolean(b.isProcessed)) {
      return a.isProcessed ? -1 : 1;
    }

    if (a.index != null && b.index != null) return a.index - b.index;
    if (a.index != null) return -1;
    if (b.index != null) return 1;
    return 0;
  });

  const timeline: IRoutePdfTimelineItem[] = [];
  const markers: IPdfMapPdvMarker[] = [];
  let previousDayKey: string | null = null;

  sorted.forEach((client, index) => {
    const visitTime = getClientVisitTime(client, client.deliveryId, visitByKey);
    const timeLabel = formatRouteTime(visitTime);
    const invoiceTotal = (client.invoicesTotal || []).reduce(
      (acc, curr) => acc + (Number(curr.amount) || 0),
      0
    );
    const visits = (visitsByDeliveryId[client.deliveryId] || []).filter((v) =>
      matchesVisitClient(v.clientId, { id: client.id, clientId: client.clientId })
    );
    const hasVisit = Boolean(client.visitedAt) || visits.length > 0;
    const metadataVisit = resolveVisitForClient(visitByKey, client.deliveryId, client);
    const battery = metadataVisit?.metadata?.battery;
    const savingEnergyMode = Boolean(metadataVisit?.metadata?.savingEnergyMode);
    const airplaneMode = readAirplaneMode(
      metadataVisit?.metadata as unknown as Record<string, unknown> | undefined
    );

    const currentDayKey = getVisitDayKey(visitTime);
    const dayLabel = getVisitDayLabel(visitTime);
    const daySeparatorLabel =
      dayLabel && currentDayKey && previousDayKey && currentDayKey !== previousDayKey
        ? dayLabel
        : undefined;
    if (currentDayKey) previousDayKey = currentDayKey;

    timeline.push({
      kind: 'stop',
      time: timeLabel,
      duration: undefined,
      code: String(client.clientId || client.id || '—'),
      name: client.name || 'Sin nombre',
      detail: `$${formatMoney(invoiceTotal)} · ${client.bulks ?? 0} bultos`,
      visitedLabel: client.isVisited || hasVisit ? 'VISITADO' : 'NO VISITADO',
      statusBadges: toPdfStatusBadges(client),
      rejectionDetail: toPdfRejectionDetail(client),
      batteryLabel: formatBatteryLabel(battery),
      deviceStatusLabels: buildDeviceStatusLabels({
        savingEnergyMode,
        airplaneMode,
      }),
      daySeparatorLabel,
    });

    const lat = parseCoord(client.location?.latitude);
    const lng = parseCoord(client.location?.longitude);
    if (lat != null && lng != null && !(lat === 0 && lng === 0)) {
      markers.push({
        lat,
        lng,
        index: index + 1,
        color: client.isProcessed ? '#0b7731' : '#777778',
        timeLabel: timeLabel !== '--:--:--' ? timeLabel : undefined,
      });
    }
  });

  return { timeline, markers };
};

/** Prefer animation overlay times when available; otherwise route GPS range. */
export const resolveExportTimeWindow = (opts: {
  overlayStart: Moment | null;
  overlayEnd: Moment | null;
  overlayVisible: boolean;
  routeStart: Moment | null;
  routeEnd: Moment | null;
}) => {
  const start =
    opts.overlayVisible && opts.overlayStart?.isValid()
      ? opts.overlayStart
      : opts.routeStart;
  const end =
    opts.overlayVisible && opts.overlayEnd?.isValid()
      ? opts.overlayEnd
      : opts.routeEnd;

  return {
    startLabel: formatRouteTime(start),
    endLabel: formatRouteTime(end),
  };
};
