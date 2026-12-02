"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ordersApi } from "../api/api";

/** Disabled until the user is known. */
export const useMyOrdersQuery = (userId: string | null, page: number) =>
  useQuery({
    queryKey: ["myOrders", userId, page],
    queryFn: () => ordersApi.mine(userId as string, page),
    enabled: Boolean(userId),
    placeholderData: keepPreviousData,
    // Personal data: refetched each time the account page opens.
    staleTime: 0,
  });
