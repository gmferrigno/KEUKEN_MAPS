import moment from 'moment';
import {
  assembleDriverRoutePdfParams,
  assembleSellerRoutePdfParams,
  type BulkExportProgress,
} from './assembleRoutePdfExport';
import { exportBulkRoutePdf, type IExportRoutePdfParams } from './exportRoutePdf';
import {
  fetchDriverDayBundle,
  fetchSellerDayBundle,
} from './fetchRouteDayBundle';
import {
  validateExportDateRange,
  type DateRangeValue,
} from './dateRangeHelpers';

export type RangeExportProgress = BulkExportProgress & {
  skippedEmpty: number;
};

const assertNotAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) {
    throw new DOMException('Exportación cancelada', 'AbortError');
  }
};

export const exportSellerRangeRoutePdf = async (opts: {
  enterpriseId: number;
  sellerId: number;
  sellerName?: string | null;
  color?: string | null;
  range: DateRangeValue;
  signal?: AbortSignal;
  onProgress?: (progress: RangeExportProgress) => void;
}): Promise<{ exported: number; skippedEmpty: number }> => {
  const validation = validateExportDateRange(opts.range);
  if (!validation.ok) {
    throw new Error(validation.message);
  }

  const { days } = validation;
  const sections: IExportRoutePdfParams[] = [];
  let skippedEmpty = 0;

  for (let i = 0; i < days.length; i++) {
    assertNotAborted(opts.signal);
    const dayIso = days[i];
    opts.onProgress?.({
      current: i + 1,
      total: days.length,
      label: dayIso,
      skippedEmpty,
    });

    const bundle = await fetchSellerDayBundle({
      enterpriseId: opts.enterpriseId,
      sellerId: opts.sellerId,
      sellerName: opts.sellerName,
      dayIso,
    });

    if (!bundle) {
      skippedEmpty += 1;
      continue;
    }

    const params = await assembleSellerRoutePdfParams({
      sellerId: opts.sellerId,
      sellerName: opts.sellerName,
      sellerMeta: bundle.sellerMeta,
      color: opts.color,
      routes: bundle.routes,
      orders: bundle.orders,
      clients: bundle.clients,
      clientsBySeller: bundle.clientsBySeller,
      gpsEvents: bundle.gpsEvents,
      date: dayIso,
      overlayVisible: false,
    });

    sections.push({
      ...params,
      dateLabel: moment(dayIso).format('DD/MM/YYYY'),
      fileName: `ruta_vendedor_${opts.sellerId}_${dayIso}`,
    });
  }

  if (!sections.length) {
    throw new Error('No hay rutas en el rango seleccionado para exportar');
  }

  assertNotAborted(opts.signal);
  const from = moment(days[0]).format('YYYYMMDD');
  const to = moment(days[days.length - 1]).format('YYYYMMDD');
  await exportBulkRoutePdf(
    sections,
    `ruta_vendedor_${opts.sellerId}_${from}_${to}`
  );

  return { exported: sections.length, skippedEmpty };
};

export const exportDriverRangeRoutePdf = async (opts: {
  enterpriseId: number;
  driverId: number;
  driverName?: string | null;
  color?: string | null;
  range: DateRangeValue;
  signal?: AbortSignal;
  onProgress?: (progress: RangeExportProgress) => void;
}): Promise<{ exported: number; skippedEmpty: number }> => {
  const validation = validateExportDateRange(opts.range);
  if (!validation.ok) {
    throw new Error(validation.message);
  }

  const { days } = validation;
  const sections: IExportRoutePdfParams[] = [];
  let skippedEmpty = 0;

  for (let i = 0; i < days.length; i++) {
    assertNotAborted(opts.signal);
    const dayIso = days[i];
    opts.onProgress?.({
      current: i + 1,
      total: days.length,
      label: dayIso,
      skippedEmpty,
    });

    const bundle = await fetchDriverDayBundle({
      enterpriseId: opts.enterpriseId,
      driverId: opts.driverId,
      dayIso,
    });

    if (!bundle) {
      skippedEmpty += 1;
      continue;
    }

    const params = await assembleDriverRoutePdfParams({
      driverId: opts.driverId,
      driverName: opts.driverName,
      color: opts.color,
      routes: bundle.routes,
      deliveries: bundle.deliveries,
      clientIdsByDeliveryId: bundle.clientIdsByDeliveryId,
      clientByDeliveryKey: bundle.clientByDeliveryKey,
      visitByKey: bundle.visitByKey,
      visitsByDeliveryId: bundle.visitsByDeliveryId,
      date: dayIso,
      overlayVisible: false,
    });

    sections.push({
      ...params,
      dateLabel: moment(dayIso).format('DD/MM/YYYY'),
      fileName: `ruta_chofer_${opts.driverId}_${dayIso}`,
    });
  }

  if (!sections.length) {
    throw new Error('No hay rutas en el rango seleccionado para exportar');
  }

  assertNotAborted(opts.signal);
  const from = moment(days[0]).format('YYYYMMDD');
  const to = moment(days[days.length - 1]).format('YYYYMMDD');
  await exportBulkRoutePdf(
    sections,
    `ruta_chofer_${opts.driverId}_${from}_${to}`
  );

  return { exported: sections.length, skippedEmpty };
};
