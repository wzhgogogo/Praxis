export const RESTAURANT_SCOPE_REASONS = ["NON_RESTAURANT", "OUTSIDE_JAPAN", "UNSUPPORTED_ACTION"] as const;
export type RestaurantScopeReason = typeof RESTAURANT_SCOPE_REASONS[number];

export const RESTAURANT_SCOPE_NOTICE = "Keenway only supports restaurant recommendations and availability in Japan. It does not provide rides, tickets, hotels, or other services.";
