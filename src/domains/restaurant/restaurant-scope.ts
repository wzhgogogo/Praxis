export const RESTAURANT_SCOPE_REASONS = ["NON_RESTAURANT", "OUTSIDE_JAPAN", "UNSUPPORTED_ACTION"] as const;
export type RestaurantScopeReason = typeof RESTAURANT_SCOPE_REASONS[number];

export const RESTAURANT_SCOPE_NOTICE = 'Keenway helps you find restaurant recommendations and check live table availability in Japan (it does not provide rides, tickets, hotels, or other services). Try asking something like "Sukiyaki in Ginza for 2 tomorrow at 6pm" or "Vegetarian lunch near Shibuya Station".';
