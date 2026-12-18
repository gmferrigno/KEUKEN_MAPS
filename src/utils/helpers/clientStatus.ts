import type { IClient, TClientColorMode, TClientStatus } from "../types/sellerObserver/clients.types";


export const getClientType = (client: IClient): TClientStatus => {
  if (client.hasOrder) return "VISITED";

  const hasNoSaleOrOrderList =
    client.orderListInRadius.length > 0 || client.orderListNotInRadius.length > 0;

  if (hasNoSaleOrOrderList) {
    return client.visited ? "NOSALE" : "NOVISITED";
  }

  if (!client.visited) return "PENDING";

  if (client.visited) return "UNJUSTIFIED";

  return "UNKOWN";
};

/**
 * Estado usado para colorear el marker según el modo elegido:
 * STATUS = estado completo;
 * SALE = con venta (verde) / con motivo de no venta (rojo) / sin ninguno (gris);
 * VISIT = visitado (verde) / no visitado (rojo). Con venta cuenta como visitado.
 */
export const getClientMarkerType = (client: IClient, mode: TClientColorMode): TClientStatus => {
  if (mode === "SALE") {
    if (client.hasOrder) return "VISITED";
    const hasNoSale = client.orderListInRadius.length > 0 || client.orderListNotInRadius.length > 0;
    return hasNoSale ? "NOVISITED" : "PENDING";
  }
  if (mode === "VISIT") return client.visited || client.hasOrder ? "VISITED" : "NOVISITED";
  return getClientType(client);
};

export const isVisitedWithoutOrderOrNoSale = (client: IClient): boolean =>
  getClientType(client) === "UNJUSTIFIED";


export const shouldListClientInTimeline = (client: IClient): boolean => {
  const type = getClientType(client);
  return type === "PENDING" || type === "UNJUSTIFIED" || type === "UNKOWN";
};
