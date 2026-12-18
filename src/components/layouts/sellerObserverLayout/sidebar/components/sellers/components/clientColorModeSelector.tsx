import { useAppDispatch, useAppSelector } from "../../../../../../../store/hooks";
import { setClientColorMode } from "../../../../../../../store/slices/sellerObserver/clientsSlice";
import type { TClientColorMode } from "../../../../../../../utils/types/sellerObserver/clients.types";
import ColorModeSelector, { type IColorLegendItem } from "../../../../../../colorModeSelector";

const MODES: { value: TClientColorMode; label: string }[] = [
    { value: 'STATUS', label: 'Estado' },
    { value: 'SALE', label: 'Venta' },
    { value: 'VISIT', label: 'Visita' },
];

const LEGEND: Record<TClientColorMode, IColorLegendItem[]> = {
    STATUS: [
        { color: '#0b7731', label: 'Con venta' },
        { color: '#e7c712', label: 'Visitado sin venta' },
        { color: '#bf1126', label: 'No visitado sin venta' },
        { color: '#777778', label: 'Pendiente' },
    ],
    SALE: [
        { color: '#0b7731', label: 'Con venta' },
        { color: '#bf1126', label: 'Con motivo de no venta' },
        { color: '#777778', label: 'Pendiente' },
    ],
    VISIT: [
        { color: '#0b7731', label: 'Visitado' },
        { color: '#bf1126', label: 'No visitado' },
    ],
};

const ClientColorModeSelector = () => {
    const dispatch = useAppDispatch();
    const colorMode = useAppSelector((state) => state.clients.colorMode);

    return (
        <ColorModeSelector
            title="Indicadores de Pdv's en el mapa"
            value={colorMode}
            modes={MODES}
            legend={LEGEND}
            onChange={(mode) => dispatch(setClientColorMode(mode))}
        />
    );
};

export default ClientColorModeSelector;
