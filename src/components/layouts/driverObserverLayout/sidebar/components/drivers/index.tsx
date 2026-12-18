import { useEffect, useRef, useState, type RefObject } from "react";
import { useAppSelector, useAppDispatch } from "../../../../../../store/hooks";
import Item from "./components/item";
import DeliveryClientColorModeSelector from "./components/deliveryClientColorModeSelector";
import ExpandibleList from "../../../../../expandableList";
import Empty from "../../../../../empty";
import type { IMobileUser } from "../../../../../../utils/types/mobileUser.types";
import { changeAllVisibility, changeFilteredList, changeOneVisibility, fetchAllLocationHistory } from "../../../../../../store/slices/driverObserver/driversSlice";
import { FileIcon } from '@repo/icons';
import { exportAllDriversRoutePdf } from "../../../../../../utils/helpers/assembleRoutePdfExport";
import { useNotifyRef } from "../../../../../../utils/hooks/map/useContextRef";
import { indexToColor } from "@repo/map-core";
import {
    selectVisitByDeliveryClientKey,
    selectVisitsByDeliveryId,
} from "../../../../../../store/slices/driverObserver/visitsSlice";

interface IProps {
    sidebarRef: RefObject<HTMLDivElement | null>;
}

const DriverSection = (props: IProps) => {
    const [searchValue, setSearchValue] = useState<string>('');
    const [bulkProgress, setBulkProgress] = useState<{ current: number; total: number; label: string } | null>(null);
    const bulkAbortRef = useRef<AbortController | null>(null);
    const { drivers, watchList, driverRoutes, loading, driversUI } = useAppSelector((state) => state.drivers)
    const { deliveriesByDriverId } = useAppSelector((state) => state.deliveries);
    const { clientIdsByDeliveryId, clientByDeliveryKey } = useAppSelector((state) => state.deliveryClients);
    const visitByKey = useAppSelector(selectVisitByDeliveryClientKey);
    const visitsByDeliveryId = useAppSelector(selectVisitsByDeliveryId);
    const notify = useNotifyRef();

    const { enterprise } = useAppSelector((state) => state.user);
    const { date } = useAppSelector((state) => state.sidebar);

    const isWatchingSellers = (): boolean => {
        return watchList.length > 0
    }

    const dispatch = useAppDispatch();

    useEffect(() => {
        if (enterprise.enterprise_id === -1) return
        dispatch(fetchAllLocationHistory());

    }, [date, drivers, enterprise.enterprise_id])

    const isWatched = (id: number): boolean => {
        return watchList.some((wi) => wi === id);
    }

    const changeWatchedState = (id: number) => {
        dispatch(changeOneVisibility(id));
    }

    const handleToggleVisibilities = () => {
        dispatch(changeAllVisibility(!isWatchingSellers()));
    }

    const getRelevance = (driver: IMobileUser) => {
        const search = searchValue.toLowerCase();
        let score = 0;
        if (driver.id?.toString().toLowerCase().startsWith(search)) score += 2;
        else if (driver.id?.toString().toLowerCase().includes(search)) score += 1;

        if (driver.name?.toLowerCase().startsWith(search)) score += 2;
        else if (driver.name?.toLowerCase().includes(search)) score += 1;

        return score;
    };

    const filteredSellers = [...drivers]
        .filter((a) => getRelevance(a) > 0)
        .sort((a, b) => getRelevance(b) - getRelevance(a));

    const watchedSellers = filteredSellers;

    useEffect(() => {
        const filteredIds = drivers.reduce<number[]>((acc, driver) => {
            acc.push(driver.id);
            return acc;
        }, []);

        dispatch(changeFilteredList(filteredIds));
    }, [drivers]);

    useEffect(() => {
        return () => {
            bulkAbortRef.current?.abort();
        };
    }, []);

    const exportVisibleDriversPdf = async () => {
        if (bulkProgress) return;
        if (watchedSellers.length === 0) {
            notify('No hay choferes visibles para exportar con la búsqueda actual', 'WARN');
            return;
        }

        const controller = new AbortController();
        bulkAbortRef.current = controller;
        setBulkProgress({ current: 0, total: watchedSellers.length, label: 'Preparando…' });

        try {
            const result = await exportAllDriversRoutePdf(
                watchedSellers.map((driver) => ({
                    driverId: driver.id,
                    driverName: driver.name,
                    color: driversUI[driver.id]?.color ?? driver.color ?? indexToColor(driver.id),
                    routes: driverRoutes.routes[driver.id],
                    deliveries: deliveriesByDriverId[driver.id] ?? [],
                })),
                {
                    clientIdsByDeliveryId,
                    clientByDeliveryKey,
                    visitByKey,
                    visitsByDeliveryId,
                    date,
                },
                {
                    signal: controller.signal,
                    onProgress: (progress) => setBulkProgress(progress),
                }
            );

            const skippedMsg = result.skipped > 0 ? ` (${result.skipped} sin ruta)` : '';
            notify(`PDF de ${result.exported} choferes exportado${skippedMsg}`, 'INFO');
        } catch (error: any) {
            if (error?.name === 'AbortError') {
                notify('Exportación cancelada', 'WARN');
            } else {
                notify(error?.message ?? 'No se pudo exportar el PDF de choferes', 'ERROR');
            }
        } finally {
            setBulkProgress(null);
            bulkAbortRef.current = null;
        }
    };

    return (
        <ExpandibleList
            handleToggleVisibilities={handleToggleVisibilities}
            toggleView={isWatchingSellers()}
            ammountItems={`${drivers.length}`}
            title="Conductores"
            isSticky
            setSearchValue={setSearchValue}
            sidebarRef={props.sidebarRef}
            isLoading={loading}
        >
            <div>
                <div className="my-2 px-0.5 flex gap-x-2">
                    <button
                        type="button"
                        title="Exportar a PDF los choferes visibles con la búsqueda actual"
                        disabled={Boolean(bulkProgress) || watchedSellers.length === 0}
                        onClick={exportVisibleDriversPdf}
                        className={`${bulkProgress ? 'opacity-60 cursor-wait' : 'hover:bg-focus-300 cursor-pointer'} bg-focus-500 w-full p-2 rounded-dx text-variant shadow-xs flex items-center justify-center gap-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed`}
                    >
                        <FileIcon className="stroke-variant size-3.5" />
                        <span className="text-xs font-semibold">
                            {bulkProgress
                                ? `Exportando ${bulkProgress.current}/${bulkProgress.total}: ${bulkProgress.label}`
                                : `Exportar visibles (${watchedSellers.length})`}
                        </span>
                        {bulkProgress && (
                            <span
                                role="button"
                                tabIndex={0}
                                className="text-[10px] underline text-variant/80 ml-1"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    bulkAbortRef.current?.abort();
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                        e.stopPropagation();
                                        bulkAbortRef.current?.abort();
                                    }
                                }}
                            >
                                Cancelar
                            </span>
                        )}
                    </button>
                    <DeliveryClientColorModeSelector />
                </div>

                {watchedSellers.length > 0 ? (
                    watchedSellers
                        .map((driver) => (
                            <Item
                                sidebarRef={props.sidebarRef}
                                visibleTags={false}
                                key={driver.id}
                                isWatched={isWatched(driver.id)}
                                watchList={watchList}
                                changeWatchedState={changeWatchedState}
                                routes={driverRoutes.routes[driver.id]}
                                {...driver}
                            />
                        ))) : (
                    <Empty text="No existen elementos que cumplan con estos filtros." />
                )}
            </div>
        </ExpandibleList>

    )
}

export default DriverSection;
