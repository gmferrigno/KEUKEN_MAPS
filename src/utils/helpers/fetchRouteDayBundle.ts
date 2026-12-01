import { clientsService, deliverieService, visitsService } from '@repo/firebase-services';
import type { IFDeliverie, IFDeliveryClient, IFVisit } from '@repo/api-contracts/firebase';
import moment from 'moment';
import { httpRequest } from '../../services';
import type { IClient } from '../types/sellerObserver/clients.types';
import type {
  IGps,
  IOrder,
  IOrders,
  IRoute,
  ISeller,
  RoutesByPhone,
} from '../types/sellerObserver/sellers.types';
import { deliveryClientKey } from '../../store/slices/driverObserver/clientsSlice';
import {
  visitDeliveryClientKey,
} from '../../store/slices/driverObserver/visitsSlice';
import { hasExportableRoute } from './assembleRoutePdfExport';

type NestedRoutes = Record<string, IRoute[]>;

const exportGet = <T,>(url: string, params: Record<string, unknown>): Promise<T> =>
  httpRequest({
    url,
    method: 'GET',
    params,
    isAuth: true,
    isAsync: true,
    isCancelable: false,
    timeout: 80000,
  }) as Promise<T>;

const fetchRoutesByPhone = async (
  enterpriseId: number,
  mobileUser: number,
  dayIso: string
): Promise<NestedRoutes> => {
  try {
    const response = await exportGet<RoutesByPhone>('/location/history_by_phone', {
      enterprise_id: enterpriseId,
      mobileUser,
      fecha_inicio: dayIso,
      filter_type: 'distance_speed',
      low_pass_alpha: 1,
    });
    return response || {};
  } catch {
    return {};
  }
};

export type SellerDayBundle = {
  dayIso: string;
  routes: NestedRoutes;
  orders: IOrder[];
  clients: IClient[];
  clientsBySeller: Record<number, IClient[]>;
  sellerMeta: Pick<ISeller, 'close_date' | 'state' | 'color' | 'sellerName'> | null;
  gpsEvents: IGps[];
};

export const fetchSellerDayBundle = async (opts: {
  enterpriseId: number;
  sellerId: number;
  sellerName?: string | null;
  dayIso: string;
}): Promise<SellerDayBundle | null> => {
  const { enterpriseId, sellerId, dayIso } = opts;
  const routeDateOrders = moment(dayIso).format('YYYYMMDD');

  const [routes, ordersResponse, allClients, sellers, gpsAll] = await Promise.all([
    fetchRoutesByPhone(enterpriseId, sellerId, dayIso),
    exportGet<IOrders[]>('/seller_route/orders/list', {
      enterprise: enterpriseId,
      routeDate: routeDateOrders,
      mobileUser: sellerId,
    }).catch(() => [] as IOrders[]),
    exportGet<IClient[]>('/seller_route/clients', {
      enterprise: enterpriseId,
      routeDate: dayIso,
    }).catch(() => [] as IClient[]),
    exportGet<ISeller[]>('/seller_route/routes', {
      enterprise: enterpriseId,
      routeDate: dayIso,
    }).catch(() => [] as ISeller[]),
    exportGet<IGps[]>('/location/gps', {
      enterprise_id: enterpriseId,
      routeDate: dayIso,
    }).catch(() => [] as IGps[]),
  ]);

  if (!hasExportableRoute(routes)) {
    return null;
  }

  const orders =
    ordersResponse
      .filter((block) => Number(block.mobileUser) === Number(sellerId))
      .flatMap((block) => block.orders || []) ?? [];

  const clients = allClients.filter(
    (c) => Number(c.mobileUser) === Number(sellerId)
  );
  const clientsBySeller: Record<number, IClient[]> = { [sellerId]: clients };

  const foundSeller = sellers.find((s) => Number(s.seller) === Number(sellerId));
  const sellerMeta: SellerDayBundle['sellerMeta'] = foundSeller
    ? {
        sellerName: foundSeller.sellerName,
        close_date: foundSeller.close_date,
        state: foundSeller.state,
        color: foundSeller.color,
      }
    : opts.sellerName
      ? {
          sellerName: opts.sellerName,
          close_date: '',
          state: '',
          color: null,
        }
      : null;

  const gpsEvents = (gpsAll || []).filter(
    (g) => Number(g.mobileUser) === Number(sellerId)
  );

  return {
    dayIso,
    routes,
    orders,
    clients,
    clientsBySeller,
    sellerMeta,
    gpsEvents,
  };
};

export type DriverDayBundle = {
  dayIso: string;
  routes: NestedRoutes;
  deliveries: IFDeliverie[];
  clientIdsByDeliveryId: Record<number, Array<string | number>>;
  clientByDeliveryKey: Record<string, IFDeliveryClient>;
  visitByKey: Record<string, IFVisit>;
  visitsByDeliveryId: Record<number, IFVisit[]>;
};

export const fetchDriverDayBundle = async (opts: {
  enterpriseId: number;
  driverId: number;
  dayIso: string;
}): Promise<DriverDayBundle | null> => {
  const { enterpriseId, driverId, dayIso } = opts;

  const routes = await fetchRoutesByPhone(enterpriseId, driverId, dayIso);
  if (!hasExportableRoute(routes)) {
    return null;
  }

  let deliveries: IFDeliverie[] = [];
  try {
    deliveries = await deliverieService.getAll({
      enterprise: enterpriseId,
      date: dayIso,
      driverId,
    });
  } catch {
    deliveries = [];
  }

  const clientByDeliveryKey: Record<string, IFDeliveryClient> = {};
  const clientIdsByDeliveryId: Record<number, Array<string | number>> = {};
  const visitsByDeliveryId: Record<number, IFVisit[]> = {};
  const visitByKey: Record<string, IFVisit> = {};

  await Promise.all(
    deliveries.map(async (delivery) => {
      const companyId = delivery.enterprise || enterpriseId;
      clientIdsByDeliveryId[delivery.id] = [];
      visitsByDeliveryId[delivery.id] = [];

      try {
        const clients = await clientsService.getAll({
          companyId,
          deliveryId: delivery.id,
        });
        for (const client of clients || []) {
          const key = deliveryClientKey(delivery.id, client.id);
          clientByDeliveryKey[key] = client;
          clientIdsByDeliveryId[delivery.id].push(client.id);
        }
      } catch {
        // skip delivery clients
      }

      try {
        const visits = await visitsService.getAllByDelivery({
          companyId,
          deliveryId: delivery.id,
        });
        visitsByDeliveryId[delivery.id] = visits || [];
        for (const visit of visits || []) {
          const key = visitDeliveryClientKey(visit.deliveryId || delivery.id, visit.clientId);
          const existing = visitByKey[key];
          if (!existing) {
            visitByKey[key] = visit;
          } else if (visit.isInRadius && !existing.isInRadius) {
            visitByKey[key] = visit;
          }
        }
      } catch {
        // skip visits
      }
    })
  );

  return {
    dayIso,
    routes,
    deliveries,
    clientIdsByDeliveryId,
    clientByDeliveryKey,
    visitByKey,
    visitsByDeliveryId,
  };
};
