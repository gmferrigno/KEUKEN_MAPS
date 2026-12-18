import type {
  IFDeliveryClient,
  TFDeliveryClientCollectionStatus,
  TFDeliveryClientDeliveryStatus,
  TFDeliveryClientTerminalStatus,
} from '@repo/api-contracts/firebase';

export interface IDeliveryClientStatusBadge {
  key: string;
  label: string;
  className: string;
}

const normalize = (value?: string | null) =>
  (value || '').toString().trim().toUpperCase();

export const getDeliveryStatusBadge = (
  status?: TFDeliveryClientDeliveryStatus | null
): IDeliveryClientStatusBadge => {
  switch (normalize(status)) {
    case 'COMPLETELYDELIVERED':
      return { key: 'delivery', label: 'Entregado', className: 'bg-status-success' };
    case 'PARTIALLYDELIVERED':
      return { key: 'delivery', label: 'Entrega parcial', className: 'bg-status-warning' };
    case 'REJECTED':
      return { key: 'delivery', label: 'Rechazado', className: 'bg-status-error' };
    case 'PENDING':
    default:
      return { key: 'delivery', label: 'Entrega pendiente', className: 'bg-[#777778]' };
  }
};

export const getCollectionStatusBadge = (
  status?: TFDeliveryClientCollectionStatus | null
): IDeliveryClientStatusBadge => {
  switch (normalize(status)) {
    case 'COMPLETELYCOLLECTED':
      return { key: 'collection', label: 'Cobrado', className: 'bg-status-success' };
    case 'PARTIALLYCOLLECTED':
      return { key: 'collection', label: 'Cobro parcial', className: 'bg-status-warning' };
    case 'PENDING':
    default:
      return { key: 'collection', label: 'Cobro pendiente', className: 'bg-[#777778]' };
  }
};

export const getTerminalStatusBadge = (
  status?: TFDeliveryClientTerminalStatus | null
): IDeliveryClientStatusBadge | null => {
  switch (normalize(status)) {
    case 'REJECTED':
      return { key: 'terminal', label: 'Rechazado', className: 'bg-status-error' };
    case 'FORWARDED':
      return { key: 'terminal', label: 'Reprogramado', className: 'bg-[#7C3AED]' };
    default:
      return null;
  }
};

/** True when the client has a rejection amount recorded. */
export const hasDeliveryClientRejection = (
  client: Pick<IFDeliveryClient, 'rejectedAmount'>
): boolean => {
  const amount = Number(client.rejectedAmount);
  return Number.isFinite(amount) && amount > 0;
};

/** Rechazo total: deliveryStatus (o status terminal) = REJECTED. */
export const isTotalDeliveryRejection = (
  client: Pick<IFDeliveryClient, 'status' | 'deliveryStatus'>
): boolean =>
  normalize(client.deliveryStatus) === 'REJECTED' ||
  normalize(client.status) === 'REJECTED';

/**
 * Rechazo parcial: hay rejectedAmount pero la entrega no está en rejected
 * (p.ej. entrega parcial con parte rechazada).
 */
export const isPartialDeliveryRejection = (
  client: Pick<IFDeliveryClient, 'status' | 'deliveryStatus' | 'rejectedAmount'>
): boolean =>
  hasDeliveryClientRejection(client) && !isTotalDeliveryRejection(client);

/**
 * Badge extra solo para rechazo parcial.
 * En rechazo total ya alcanza el badge "Rechazado" de deliveryStatus/status.
 */
export const getRejectionBadge = (
  client: Pick<IFDeliveryClient, 'status' | 'deliveryStatus' | 'rejectedAmount'>
): IDeliveryClientStatusBadge | null => {
  if (!isPartialDeliveryRejection(client)) return null;
  return { key: 'rejection', label: 'Rechazo parcial', className: 'bg-status-error' };
};

/**
 * Badges de delivery/collection.
 * - Si `status` es terminal (REJECTED / FORWARDED): solo ese badge
 *   (no hay collectionStatus en ese caso).
 * - Si `deliveryStatus` es REJECTED: solo entrega + sin cobro pendiente.
 * - El rechazo parcial por rejectedAmount se agrega aparte (getRejectionBadge).
 */
export const getDeliveryClientStatusBadges = (
  client: Pick<IFDeliveryClient, 'status' | 'deliveryStatus' | 'collectionStatus'>
): IDeliveryClientStatusBadge[] => {
  const terminal = getTerminalStatusBadge(client.status);
  if (terminal) {
    return [terminal];
  }

  const delivery = getDeliveryStatusBadge(client.deliveryStatus);
  if (normalize(client.deliveryStatus) === 'REJECTED') {
    return [delivery];
  }

  return [delivery, getCollectionStatusBadge(client.collectionStatus)];
};

export type TDeliveryClientColorMode = 'STATUS' | 'DELIVERY' | 'VISIT' | 'COLLECTION';

export const DELIVERY_CLIENT_COLORS = {
  OK: '#0b7731',
  PARTIAL: '#e7c712',
  BAD: '#bf1126',
  PENDING: '#777778',
  FORWARDED: '#7C3AED',
} as const;

/**
 * Color de fondo del marker de cliente de reparto según el modo:
 * STATUS = completado / pendiente;
 * DELIVERY = reprogramado / entregado / parcial / rechazado / pendiente;
 * VISIT = visitado / no visitado (completado cuenta como visitado);
 * COLLECTION = reprogramado / cobrado / parcial / pendiente.
 * Reprogramado (status FORWARDED) tiene prioridad, igual que en los badges.
 */
export const getDeliveryClientColor = (
  client: IFDeliveryClient,
  mode: TDeliveryClientColorMode
): string => {
  const { OK, PARTIAL, BAD, PENDING, FORWARDED } = DELIVERY_CLIENT_COLORS;
  const isForwarded = normalize(client.status) === 'FORWARDED';

  switch (mode) {
    case 'DELIVERY': {
      if (isForwarded) return FORWARDED;
      const status = normalize(client.deliveryStatus);
      if (status === 'COMPLETELYDELIVERED' || client.isDelivered) return OK;
      if (status === 'PARTIALLYDELIVERED') return PARTIAL;
      if (isTotalDeliveryRejection(client)) return BAD;
      return PENDING;
    }
    case 'VISIT':
      return client.isVisited || client.isProcessed ? OK : BAD;
    case 'COLLECTION': {
      if (isForwarded) return FORWARDED;
      const status = normalize(client.collectionStatus);
      if (status === 'COMPLETELYCOLLECTED') return OK;
      if (status === 'PARTIALLYCOLLECTED') return PARTIAL;
      return PENDING;
    }
    default:
      return client.isProcessed ? OK : PENDING;
  }
};
