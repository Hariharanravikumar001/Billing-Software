export interface StorefrontProduct {
  product_id: string;
  sku: string;
  name: string;
  unit: string;
  selling_price_paise: number;
  mrp_paise: number;
  brand?: string;
}

export async function fetchShopCatalog(apiBaseUrl: string, tenantId: string): Promise<{ shopName: string; products: StorefrontProduct[] }> {
  const res = await fetch(`${apiBaseUrl}/api/v1/storefront/${encodeURIComponent(tenantId)}/catalog`);
  const json = (await res.json()) as { success: boolean; data: { shopName: string; products: StorefrontProduct[] }; error?: { message: string } };
  if (!res.ok || !json.success) throw new Error(json.error?.message ?? 'Storefront unavailable');
  return json.data;
}

export async function placeOnlineOrder(
  apiBaseUrl: string,
  tenantId: string,
  order: {
    customerName: string;
    customerMobile: string;
    fulfilmentType: 'pickup' | 'delivery';
    deliveryAddress?: string;
    items: Array<{ productId: string; qtyBps: number }>;
  },
): Promise<{ order_id: string; total_paise: number; status: string }> {
  const res = await fetch(`${apiBaseUrl}/api/v1/storefront/${encodeURIComponent(tenantId)}/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(order),
  });
  const json = (await res.json()) as { success: boolean; data: { order_id: string; total_paise: number; status: string }; error?: { message: string } };
  if (!res.ok || !json.success) throw new Error(json.error?.message ?? 'Order failed');
  return json.data;
}
