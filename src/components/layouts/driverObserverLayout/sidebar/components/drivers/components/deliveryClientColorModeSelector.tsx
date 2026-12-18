import { useAppDispatch, useAppSelector } from "../../../../../../../store/hooks";
import { setDeliveryClientColorMode } from "../../../../../../../store/slices/driverObserver/clientsSlice";
import { DELIVERY_CLIENT_COLORS, type TDeliveryClientColorMode } from "../../../../../../../utils/helpers/deliveryClientStatus";
import ColorModeSelector, { type IColorLegendItem } from "../../../../../../colorModeSelector";

const { OK, PARTIAL, BAD, PENDING, FORWARDED } = DELIVERY_CLIENT_COLORS;

const MODES: { value: TDeliveryClientColorMode; label: string }[] = [
    { value: 'STATUS', label: 'Estado' },
    { value: 'DELIVERY', label: 'Entrega' },
    { value: 'VISIT', label: 'Visita' },
    { value: 'COLLECTION', label: 'Cobro' },
];

const LEGEND: Record<TDeliveryClientColorMode, IColorLegendItem[]> = {
    STATUS: [
        { color: OK, label: 'Completado' },
        { color: PENDING, label: 'Pendiente' },
    ],
    DELIVERY: [
        { color: OK, label: 'Entregado' },
        { color: PARTIAL, label: 'Entrega parcial' },
        { color: BAD, label: 'Rechazado' },
        { color: FORWARDED, label: 'Reprogramado' },
        { color: PENDING, label: 'Pendiente' },
    ],
    VISIT: [
        { color: OK, label: 'Visitado' },
        { color: BAD, label: 'No visitado' },
    ],
    COLLECTION: [
        { color: OK, label: 'Cobrado' },
        { color: PARTIAL, label: 'Cobro parcial' },
        { color: FORWARDED, label: 'Reprogramado' },
        { color: PENDING, label: 'Pendiente' },
    ],
};

const DeliveryClientColorModeSelector = () => {
    const dispatch = useAppDispatch();
    const colorMode = useAppSelector((state) => state.deliveryClients.colorMode);

    return (
        <ColorModeSelector
            title="Indicadores de Pdv's en el mapa"
            value={colorMode}
            modes={MODES}
            legend={LEGEND}
            onChange={(mode) => dispatch(setDeliveryClientColorMode(mode))}
        />
    );
};

export default DeliveryClientColorModeSelector;
