import { useEffect, useRef, useState, type RefObject } from "react";
import { useAppSelector, useAppDispatch } from "../../../../../../store/hooks";
import Item from "./components/item";
import ClientColorModeSelector from "./components/clientColorModeSelector";
import { changeAllVisibility, changeOneVisibility, changeFilteredList } from "../../../../../../store/slices/sellerObserver/sellersSlice";
import ExpandibleList from "../../../../../expandableList";
import type { ISeller } from "../../../../../../utils/types/sellerObserver/sellers.types";
import Empty from "../../../../../empty";
import CustomConfirmableButton from "../../../../../customConfirmableButton";
import useLabel from "../../../../../../utils/hooks/sidebar/useLabel";
import { FileIcon, FilterIcon, NoWatchIcon, TrashcanIcon, WatchIcon } from '@repo/icons';
import type { ITag, ITagGroup } from "../../../../../../utils/types/tags.types";
import Label from "../../../../../label";
import { getTotalSelled } from "../../../../../../store/selectors/sellers.selector";
import { formatMoney } from "../../../../../../utils/helpers/formatters";
import { exportAllSellersRoutePdf } from "../../../../../../utils/helpers/assembleRoutePdfExport";
import { useNotifyRef } from "../../../../../../utils/hooks/map/useContextRef";
import { indexToColor } from "@repo/map-core";

interface IProps {
    sidebarRef: RefObject<HTMLDivElement | null>;
    viewMode: string;
}

const SellerSection = (props: IProps) => {
    const [searchValue, setSearchValue] = useState<string>('');
    const [bulkProgress, setBulkProgress] = useState<{ current: number; total: number; label: string } | null>(null);
    const bulkAbortRef = useRef<AbortController | null>(null);
    const { sellers, watchList, onlineStatus, sellerRoutes, filterList, loading, sellerOrders, sellerById, sellersUI, sellerGps } = useAppSelector((state) => state.sellers)
    const { clientsBySeller } = useAppSelector((state) => state.clients);
    const { date } = useAppSelector((state) => state.sidebar);
    const notify = useNotifyRef();

    const totalSelled = useAppSelector(getTotalSelled());

    const { sellersTagList } = useAppSelector((state) => state.tags);

    const isWatchingSellers = (): boolean => {
        return watchList.length > 0
    }


    const dispatch = useAppDispatch();

    const {
        tagsFiltered,
        setTagsFiltered,
        resetFilters,
        matchesFilters,
        isFiltering,
        setIsFiltering,
        viewFilters,
        setViewFilters,
        initGroupTag,
        getValuesToRender,
    } = useLabel();

    const isWatched = (id: number): boolean => {
        return watchList.some((wi) => wi === id);
    }

    const changeWatchedState = (id: number) => {
        dispatch(changeOneVisibility(id));
    }

    const handleToggleVisibilities = () => {
        dispatch(changeAllVisibility(!isWatchingSellers()));
    }

    const getRelevance = (seller: ISeller) => {
        const search = searchValue.toLowerCase();
        let score = 0;
        if (seller.seller?.toString().toLowerCase().startsWith(search)) score += 2;
        else if (seller.seller?.toString().toLowerCase().includes(search)) score += 1;

        if (seller.sellerName?.toLowerCase().startsWith(search)) score += 2;
        else if (seller.sellerName?.toLowerCase().includes(search)) score += 1;

        return score;
    };

    const filteredSellers = [...sellers]
        .filter((a) => getRelevance(a) > 0)
        .sort((a, b) => getRelevance(b) - getRelevance(a));

    const watchedSellers = filteredSellers.filter((seller) =>
        filterList.includes(seller.seller)
    );

    const LabelList = (gr: ITagGroup | ITag, onlySelecteds: boolean) => {
        return (
            <div key={gr.key} className="flex flex-wrap gap-1.5">
                {getValuesToRender(gr, onlySelecteds).map((tg) => (
                    <Label
                        key={`${gr.key}-${tg}`}
                        tag={tg}
                        groupKey={gr.key}
                        tagsFiltered={tagsFiltered}
                        setTagsFiltered={setTagsFiltered}
                    >
                        {tg}
                    </Label>
                ))}
            </div>
        );
    };


    useEffect(() => {
        const filteredIds = sellers.reduce<number[]>((acc, sel) => {
            const channelMatches = matchesFilters(sel);

            if (channelMatches) {
                acc.push(sel.seller);
            }

            return acc;
        }, []);

        dispatch(changeFilteredList(filteredIds));
    }, [sellers, tagsFiltered]);

    useEffect(() => {
        initGroupTag(sellersTagList);
    }, [sellersTagList]);

    useEffect(() => {
        return () => {
            bulkAbortRef.current?.abort();
        };
    }, []);

    const exportVisibleSellersPdf = async () => {
        if (bulkProgress) return;
        if (watchedSellers.length === 0) {
            notify('No hay vendedores visibles para exportar con los filtros actuales', 'WARN');
            return;
        }

        const controller = new AbortController();
        bulkAbortRef.current = controller;
        setBulkProgress({ current: 0, total: watchedSellers.length, label: 'Preparando…' });

        try {
            const result = await exportAllSellersRoutePdf(
                watchedSellers.map((seller) => ({
                    sellerId: seller.seller,
                    sellerName: seller.sellerName,
                    sellerMeta: sellerById[seller.seller] ?? seller,
                    color: sellersUI[seller.seller]?.color ?? seller.color ?? indexToColor(seller.seller),
                    routes: sellerRoutes.routes[seller.seller],
                    orders: sellerOrders.orders[seller.seller] ?? [],
                    clients: clientsBySeller[seller.seller] ?? [],
                    gpsEvents: sellerGps.gps[seller.seller] ?? [],
                })),
                { clientsBySeller, date },
                {
                    signal: controller.signal,
                    onProgress: (progress) => setBulkProgress(progress),
                }
            );

            const skippedMsg = result.skipped > 0 ? ` (${result.skipped} sin ruta)` : '';
            notify(`PDF de ${result.exported} vendedores exportado${skippedMsg}`, 'INFO');
        } catch (error: any) {
            if (error?.name === 'AbortError') {
                notify('Exportación cancelada', 'WARN');
            } else {
                notify(error?.message ?? 'No se pudo exportar el PDF de vendedores', 'ERROR');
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
            ammountItems={`${filterList.length}/${sellers.length}`}
            title="Vendedores"
            subtitle={<p className="text-xs text-main/80">Total vendido: <span className="text-focus-300 before:content-['$'] font-bold">{formatMoney(totalSelled)}</span></p>}
            isSticky
            setSearchValue={setSearchValue}
            sidebarRef={props.sidebarRef}
            isLoading={loading}
        >
            <div>
                {sellersTagList.length > 0 && (
                    <div className="p-2.5 bg-primary-950/40 backdrop-blur-xl border border-main/10 my-2 rounded-dx shadow-xs">
                        <div className="flex flex-col">
                            <div className="flex gap-x-2">
                                <CustomConfirmableButton
                                    onClick={() => { setViewFilters(!viewFilters); setIsFiltering(false); }}
                                    className="w-10 p-2 bg-focus-500 hover:bg-focus-300 rounded-dx text-variant transition-colors shadow-xs flex justify-center items-center cursor-pointer"
                                    hasConfirmation={false}>
                                    {viewFilters ? <WatchIcon className="size-4.5 stroke-variant" /> : <NoWatchIcon className="size-4.5 stroke-variant" />}
                                </CustomConfirmableButton>
                                <CustomConfirmableButton
                                    onClick={() => { setIsFiltering(!isFiltering); setViewFilters(true); }}
                                    hasConfirmation={false}
                                    className="p-2 rounded-dx bg-focus-500 hover:bg-focus-300 flex justify-center items-center w-full text-variant transition-colors shadow-xs cursor-pointer">
                                    <p className="text-variant mr-2 text-xs font-semibold">{!isFiltering ? 'Mostrar filtros' : 'Ocultar filtros'}</p>
                                    <FilterIcon className="size-4 fill-variant" />
                                </CustomConfirmableButton>
                                <CustomConfirmableButton
                                    onClick={resetFilters}
                                    className={`w-10 p-2 rounded-dx transition-colors shadow-xs flex justify-center items-center ${tagsFiltered.length > 0 ? 'bg-focus-500 hover:bg-focus-300 text-variant cursor-pointer' : 'bg-focus-500/30 opacity-40 text-variant cursor-not-allowed'}`}
                                    hasConfirmation={false}>
                                    <TrashcanIcon className="size-4.5 stroke-variant" />
                                </CustomConfirmableButton>
                            </div>
                            {!isFiltering && viewFilters && (
                                <div className="flex flex-col w-full gap-y-2 mt-2">
                                    <div className="flex flex-col gap-y-1.5 gap-x-1 bg-none">
                                        {!!tagsFiltered.length ? (
                                            tagsFiltered.map((tg) => {
                                                return (
                                                    <div key={tg.key} className="flex flex-col gap-y-1">
                                                        <h3 className="text-main/70 italic text-xs ml-1">
                                                            -{sellersTagList.find((gr) => gr.key === tg.key)?.title ?? '-'}
                                                        </h3>
                                                        <div className="bg-primary-500/20 border border-main/10 flex flex-wrap rounded-dx p-2">
                                                            {LabelList(tg, true)}
                                                        </div>
                                                    </div>
                                                );
                                            })
                                        ) : (
                                            <Empty className="!rounded-dx !text-xs !p-2.5" text="Aún no seleccionaste ningún filtro." />
                                        )}
                                    </div>
                                </div>
                            )}
                            {isFiltering && viewFilters && (
                                <div className="w-full flex flex-col mt-2">
                                    <div className="w-full flex flex-col gap-y-2 gap-x-1">
                                        {sellersTagList.map((gr) => {
                                            return gr.labels.length > 0 ? (
                                                <div key={gr.id} className="bg-primary-500/20 border border-main/10 flex flex-wrap rounded-dx p-2.5">
                                                    {LabelList(gr, false)}
                                                </div>
                                            ) : null;
                                        })}
                                    </div>
                                    <CustomConfirmableButton
                                        onClick={() => { setIsFiltering(!isFiltering); setViewFilters(true); }}
                                        hasConfirmation={false}
                                        className="p-2 rounded-dx bg-focus-500 hover:bg-focus-300 flex justify-center items-center mt-2 w-full text-variant transition-colors shadow-xs cursor-pointer">
                                        <p className="text-variant mr-2 text-xs font-semibold">{!isFiltering ? 'Mostrar filtros' : 'Ocultar filtros'}</p>
                                        <FilterIcon className="size-4 fill-variant" />
                                    </CustomConfirmableButton>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                <div className="my-2 px-0.5 flex gap-x-2">
                    <button
                        type="button"
                        title="Exportar a PDF los vendedores visibles con los filtros actuales"
                        disabled={Boolean(bulkProgress) || watchedSellers.length === 0}
                        onClick={exportVisibleSellersPdf}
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
                    <ClientColorModeSelector />
                </div>

                {filteredSellers.length ? (
                    watchedSellers.length > 0 ? (
                        watchedSellers
                            .map((seller) => (
                                <Item
                                    sidebarRef={props.sidebarRef}
                                    viewMode={props.viewMode}
                                    visibleTags={viewFilters}
                                    key={seller.seller}
                                    isWatched={isWatched(seller.seller)}
                                    watchList={watchList}
                                    status={onlineStatus[seller.seller]}
                                    changeWatchedState={changeWatchedState}
                                    routes={sellerRoutes.routes[seller.seller]}
                                    {...seller}
                                />
                            ))
                    ) : (
                        <Empty text="No existen elementos que cumplan con estos filtros." />
                    )
                ) : (
                    <Empty text="No hay elementos que coincidan con la búsqueda." />
                )}
            </div>
        </ExpandibleList>
    );
};

export default SellerSection;
