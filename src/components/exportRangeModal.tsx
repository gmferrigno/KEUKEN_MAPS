import { useMemo, useRef, useState } from 'react';
import { CalendarDate, getLocalTimeZone, today } from '@internationalized/date';
import CustomDateRangePicker from './customDateRangePicker';
import { useModalRef } from '../utils/hooks/map/useContextRef';
import {
  countInclusiveDays,
  validateExportDateRange,
  type DateRangeValue,
} from '../utils/helpers/dateRangeHelpers';
import {
  exportDriverRangeRoutePdf,
  exportSellerRangeRoutePdf,
  type RangeExportProgress,
} from '../utils/helpers/exportRangeRoutePdf';

type CommonProps = {
  enterpriseId: number;
  color?: string | null;
  onDone?: (result: { exported: number; skippedEmpty: number }) => void;
  onError?: (message: string) => void;
};

type SellerProps = CommonProps & {
  kind: 'seller';
  sellerId: number;
  sellerName?: string | null;
};

type DriverProps = CommonProps & {
  kind: 'driver';
  driverId: number;
  driverName?: string | null;
};

export type ExportRangeModalProps = SellerProps | DriverProps;

const todayRange = (): DateRangeValue => {
  const d = today(getLocalTimeZone());
  return { start: d, end: d };
};

const ExportRangeModal = (props: ExportRangeModalProps) => {
  const { CloseModal } = useModalRef();
  const [range, setRange] = useState<DateRangeValue | null>(() => todayRange());
  const [progress, setProgress] = useState<RangeExportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const isExporting = Boolean(progress);
  const personLabel =
    props.kind === 'seller'
      ? props.sellerName || `Vendedor #${props.sellerId}`
      : props.driverName || `Chofer #${props.driverId}`;

  const validation = useMemo(() => validateExportDateRange(range), [range]);
  const dayCount = range?.start && range?.end ? countInclusiveDays(range.start, range.end) : 0;

  const handleExport = async () => {
    if (isExporting) return;
    setError(null);

    const check = validateExportDateRange(range);
    if (!check.ok || !range) {
      setError(check.ok ? 'Rango inválido' : check.message);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setProgress({ current: 0, total: check.days.length, label: 'Preparando…', skippedEmpty: 0 });

    try {
      const result =
        props.kind === 'seller'
          ? await exportSellerRangeRoutePdf({
              enterpriseId: props.enterpriseId,
              sellerId: props.sellerId,
              sellerName: props.sellerName,
              color: props.color,
              range,
              signal: controller.signal,
              onProgress: setProgress,
            })
          : await exportDriverRangeRoutePdf({
              enterpriseId: props.enterpriseId,
              driverId: props.driverId,
              driverName: props.driverName,
              color: props.color,
              range,
              signal: controller.signal,
              onProgress: setProgress,
            });

      props.onDone?.(result);
      CloseModal();
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        props.onError?.('Exportación cancelada');
        CloseModal();
      } else {
        const message = err?.message ?? 'No se pudo exportar el PDF';
        setError(message);
        props.onError?.(message);
      }
    } finally {
      setProgress(null);
      abortRef.current = null;
    }
  };

  return (
    <div className="flex flex-col gap-y-3 min-w-[320px] max-w-[420px]">
      <div>
        <h2 className="text-main font-semibold text-base">Exportar ruta por rango</h2>
        <p className="text-main/70 text-xs mt-0.5">{personLabel}</p>
        <p className="text-main/50 text-[11px] mt-1">
          Una sección por día (mapa + timeline). Máximo 1 mes. Días sin ruta se omiten.
        </p>
      </div>

      <CustomDateRangePicker
        title="Rango de fechas"
        variant="form"
        value={range}
        maxValue={today(getLocalTimeZone()) as CalendarDate}
        handleChange={setRange}
        isDisabled={isExporting}
        isInvalid={Boolean(range) && !validation.ok}
      />

      {range && validation.ok && (
        <p className="text-[11px] text-main/60">
          {dayCount} día{dayCount === 1 ? '' : 's'} seleccionado{dayCount === 1 ? '' : 's'}
        </p>
      )}
      {range && !validation.ok && (
        <p className="text-[11px] text-status-error">{validation.message}</p>
      )}
      {error && <p className="text-[11px] text-status-error">{error}</p>}

      {progress && (
        <div className="flex items-center justify-between gap-2 text-[11px] text-focus-300">
          <span>
            Día {progress.current}/{progress.total}: {progress.label}
            {progress.skippedEmpty > 0 ? ` · ${progress.skippedEmpty} sin ruta` : ''}
          </span>
          <button
            type="button"
            className="underline text-main/70 hover:text-main cursor-pointer"
            onClick={() => abortRef.current?.abort()}
          >
            Cancelar
          </button>
        </div>
      )}

      <div className="flex gap-2 mt-1">
        <button
          type="button"
          disabled={isExporting}
          onClick={() => CloseModal()}
          className="flex-1 p-2 rounded-dx border border-main/15 text-main text-xs font-semibold hover:bg-primary-500/20 transition-colors cursor-pointer disabled:opacity-40"
        >
          Cerrar
        </button>
        <button
          type="button"
          disabled={isExporting || !validation.ok}
          onClick={handleExport}
          className={`${isExporting ? 'opacity-60 cursor-wait' : 'hover:bg-focus-300 cursor-pointer'} flex-1 p-2 rounded-dx bg-focus-500 text-variant text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed`}
        >
          {isExporting ? 'Exportando…' : 'Exportar PDF'}
        </button>
      </div>
    </div>
  );
};

export default ExportRangeModal;
