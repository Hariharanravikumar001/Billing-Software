import crypto from 'node:crypto';
import { Router, RequestHandler } from 'express';
import { z } from 'zod';
import { requirePermission, requireSuperAdmin } from '../../middleware/rbac';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../lib/errors';
import { makeId, nowIso } from '../../lib/id';
import { addPaise } from '@retail/shared';

const supportSchema = z.object({
  subject: z.string().trim().min(3).max(150),
  description: z.string().trim().min(5).max(5000),
  priority: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
});

const integrationSchema = z.object({
  provider: z.enum(['zoho_books', 'zoho_inventory', 'zoho_crm', 'zoho_analytics', 'zoho_desk', 'whatsapp']),
  externalOrgId: z.string().trim().max(80).optional(),
  config: z.record(z.unknown()).default({}),
});

const onlineOrderSchema = z
  .object({
    customerName: z.string().trim().max(150).optional().default(''),
    customerMobile: z
      .string()
      .trim()
      .max(15)
      .refine((val) => val === '' || /^[0-9+]{10,15}$/.test(val), 'Mobile must be 10-15 digits when provided')
      .optional()
      .default(''),
    fulfilmentType: z.enum(['pickup', 'delivery']).default('pickup'),
    paymentMethod: z.enum(['cash', 'cod', 'upi', 'card', 'bank_transfer']).default('cash'),
    paymentReference: z.string().trim().max(120).optional().default(''),
    deliveryAddress: z.string().trim().max(255).optional().default(''),
    notes: z.string().trim().max(500).optional().default(''),
    items: z.array(z.object({ productId: z.string().min(2), qtyBps: z.number().int().positive() })).min(1),
  })
  .superRefine((data, ctx) => {
    if (data.fulfilmentType === 'delivery' && data.deliveryAddress.trim().length < 5) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['deliveryAddress'],
        message: 'Delivery address (at least 5 characters) is required for Home Delivery orders',
      });
    }
  });

export function createSaaSAndCommerceRouters(authMiddleware: RequestHandler) {
  // Subscriptions (Free launch active by default, paid checkout disabled, signed webhook ready)
  const subscriptions = Router();

  subscriptions.get('/current', authMiddleware, requirePermission('tenant.view'), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      let sub = await req.store.findOne('shop_subscriptions', [{ column: 'tenant_id', value: tenantId }]);
      if (!sub) {
        sub = await req.store.insertRow('shop_subscriptions', {
          sub_id: makeId('sub'),
          tenant_id: tenantId,
          plan_code: 'free_launch',
          billing_cycle: 'free',
          status: 'active',
          current_period_end: '',
          updated_at: nowIso(),
        });
      }
      res.status(200).json({
        success: true,
        data: { subscription: sub, paidCheckoutEnabled: false },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  // Payment webhook verifier — NEVER trusts frontend payment-success messages
  subscriptions.post('/webhook/:provider', async (req, res, next) => {
    try {
      const provider = String(req.params.provider);
      const signature = req.header('x-webhook-signature') ?? '';
      const secret = process.env.SUBSCRIPTION_WEBHOOK_SECRET ?? '';
      if (!secret) {
        throw new AppError('FORBIDDEN', 'Subscription webhook secret is not configured');
      }
      const expected = crypto.createHmac('sha256', secret).update(JSON.stringify(req.body ?? {})).digest('hex');
      const sigBuf = Buffer.from(signature, 'utf8');
      const expBuf = Buffer.from(expected, 'utf8');
      const valid = sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);

      const externalEventId = String((req.body as { eventId?: string })?.eventId ?? makeId('evt'));
      await req.store.insertRow('payment_webhook_events', {
        event_id: makeId('whe'),
        provider,
        external_event_id: valid ? externalEventId : `rejected_${makeId('rej')}_${externalEventId}`.slice(0, 120),
        signature_valid: String(valid),
        payload_json: JSON.stringify(req.body ?? {}),
        status: valid ? 'processed' : 'rejected',
        created_at: nowIso(),
      });

      if (!valid) {
        throw new AppError('FORBIDDEN', 'Invalid payment webhook signature');
      }
      res.status(200).json({ success: true, data: { received: true, externalEventId }, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  subscriptions.post('/support-cases', authMiddleware, validateBody(supportSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof supportSchema>;
      const created = await req.store.insertRow('support_cases', {
        case_id: makeId('cas'),
        tenant_id: req.auth!.tenantId,
        subject: input.subject,
        description: input.description,
        case_priority: input.priority,
        status: 'open',
        created_at: nowIso(),
      });
      res.status(201).json({ success: true, data: created, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  subscriptions.get('/announcements', authMiddleware, async (req, res, next) => {
    try {
      const rows = await req.store.findMany('system_announcements', {
        where: [{ column: 'status', value: 'active' }],
        orderBy: { column: 'created_at', direction: 'DESC' },
        limit: 20,
      });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  // Super-Admin announcement publishing
  subscriptions.post('/announcements', authMiddleware, requireSuperAdmin(), async (req, res, next) => {
    try {
      const { title, body } = req.body as { title: string; body: string };
      const created = await req.store.insertRow('system_announcements', {
        announcement_id: makeId('ann'),
        title: String(title ?? 'Announcement').slice(0, 150),
        body: String(body ?? ''),
        audience: 'all',
        status: 'active',
        created_at: nowIso(),
      });
      res.status(201).json({ success: true, data: created, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  // Optional Zoho ecosystem integrations (standalone when disconnected)
  const integrations = Router();
  integrations.use(authMiddleware);

  integrations.get('/', requirePermission('settings.view'), async (req, res, next) => {
    try {
      const rows = await req.store.findMany('integration_connections', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        limit: 50,
      });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  integrations.put('/', requirePermission('settings.manage'), validateBody(integrationSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof integrationSchema>;
      const tenantKey = `${req.auth!.tenantId}::${input.provider}`;
      const existing = await req.store.findOne<{ ROWID: string }>('integration_connections', [
        { column: 'tenant_key', value: tenantKey },
      ]);
      const now = nowIso();
      if (existing) {
        const updated = await req.store.updateByRowId('integration_connections', existing.ROWID, {
          status: 'connected',
          external_org_id: input.externalOrgId ?? '',
          config_json: JSON.stringify(input.config),
          updated_at: now,
        });
        res.status(200).json({ success: true, data: updated, meta: { requestId: req.requestId } });
        return;
      }
      const created = await req.store.insertRow('integration_connections', {
        conn_id: makeId('int'),
        tenant_id: req.auth!.tenantId,
        tenant_key: tenantKey,
        provider: input.provider,
        status: 'connected',
        external_org_id: input.externalOrgId ?? '',
        config_json: JSON.stringify(input.config),
        last_synced_at: '',
        updated_at: now,
      });
      res.status(201).json({ success: true, data: created, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  integrations.post('/:provider/preview-sync', requirePermission('settings.view'), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const provider = String(req.params.provider);
      const [sales, products, customers, bills] = await Promise.all([
        req.store.findMany('sales', { where: [{ column: 'tenant_id', value: tenantId }], limit: 10 }),
        req.store.findMany('products', { where: [{ column: 'tenant_id', value: tenantId }], limit: 10 }),
        req.store.findMany('customers', { where: [{ column: 'tenant_id', value: tenantId }], limit: 10 }),
        req.store.findMany('purchase_bills', { where: [{ column: 'tenant_id', value: tenantId }], limit: 10 }),
      ]);

      let payload: unknown;
      switch (provider) {
        case 'zoho_books':
          payload = { target: 'POST /books/v3/invoices', oauthRequired: true, invoices: sales, vendorBills: bills };
          break;
        case 'zoho_inventory':
          payload = { target: 'POST /inventory/v1/items', oauthRequired: true, items: products };
          break;
        case 'zoho_crm':
          payload = { target: 'POST /crm/v6/Contacts', oauthRequired: true, contacts: customers };
          break;
        case 'zoho_analytics':
          payload = { target: 'POST /restapi/v2/workspaces/.../data', oauthRequired: true, rowCount: sales.length, sample: sales };
          break;
        case 'zoho_desk':
          payload = { target: 'POST /api/v1/tickets', oauthRequired: true, tenantId, sampleSubject: 'POS Support Inquiry' };
          break;
        case 'whatsapp':
          payload = {
            target: 'POST https://graph.facebook.com/v20.0/{PHONE_NUMBER_ID}/messages',
            tokenRequired: true,
            template: {
              messaging_product: 'whatsapp',
              to: (customers[0] as { mobile?: string } | undefined)?.mobile ?? '<customer_mobile>',
              type: 'text',
              text: { body: `Invoice ${(sales[0] as { invoice_number?: string } | undefined)?.invoice_number ?? 'INV-000001'} thank you for shopping with us!` },
            },
          };
          break;
        default:
          throw new AppError('NOT_FOUND', `Unsupported integration provider: ${provider}`);
      }

      res.status(200).json({
        success: true,
        data: { provider, mode: 'preview_only_oauth_required', payload },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  integrations.post('/:provider/disconnect', requirePermission('settings.manage'), async (req, res, next) => {
    try {
      const existing = await req.store.findOne<{ ROWID: string }>('integration_connections', [
        { column: 'tenant_key', value: `${req.auth!.tenantId}::${String(req.params.provider)}` },
      ]);
      if (!existing) throw new AppError('NOT_FOUND', 'Integration not found');
      const updated = await req.store.updateByRowId('integration_connections', existing.ROWID, {
        status: 'disconnected',
        updated_at: nowIso(),
      });
      res.status(200).json({ success: true, data: updated, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  // Public Online Storefront (reserves stock from stock_balances so counter & web never oversell)
  const storefront = Router();

  storefront.get('/:tenantId/catalog', async (req, res, next) => {
    try {
      const tenantId = String(req.params.tenantId);
      const tenant = await req.store.findOne<{ shop_name: string; status: string }>('tenants', [
        { column: 'tenant_id', value: tenantId },
      ]);
      if (!tenant || tenant.status === 'suspended') throw new AppError('NOT_FOUND', 'Shop storefront unavailable');
      const [products, balances, categories, translations] = await Promise.all([
        req.store.findMany<{ product_id: string }>('products', {
          where: [{ column: 'tenant_id', value: tenantId }, { column: 'status', value: 'active' }],
          columns: [
            'product_id',
            'sku',
            'name',
            'description',
            'image_url',
            'category_id',
            'unit',
            'selling_price_paise',
            'mrp_paise',
            'gst_rate_bps',
            'tax_inclusive',
            'brand',
          ],
          limit: 200,
        }),
        req.store.findMany<{ product_id: string; on_hand_bps: number; reserved_bps: number }>('stock_balances', {
          where: [{ column: 'tenant_id', value: tenantId }],
          limit: 300,
        }),
        req.store.findMany('product_categories', {
          where: [{ column: 'tenant_id', value: tenantId }],
          limit: 100,
        }),
        req.store.findMany<{ product_id: string; language_code: string; product_name: string }>('product_translations', {
          where: [{ column: 'tenant_id', value: tenantId }],
          limit: 300,
        }),
      ]);
      const availMap = new Map<string, number>();
      for (const b of balances) {
        const cur = availMap.get(b.product_id) ?? 0;
        availMap.set(b.product_id, cur + (Number(b.on_hand_bps) - Number(b.reserved_bps)));
      }
      const trMap = new Map<string, Array<{ language_code: string; product_name: string }>>();
      for (const tr of translations) {
        const list = trMap.get(tr.product_id) ?? [];
        list.push({ language_code: tr.language_code, product_name: tr.product_name });
        trMap.set(tr.product_id, list);
      }
      const enriched = products.map((p) => {
        const trs = trMap.get(p.product_id) ?? [];
        const taName = trs.find((x) => x.language_code === 'ta')?.product_name ?? '';
        return {
          ...p,
          tamil_name: taName,
          translations: trs,
          available_qty: availMap.has(p.product_id) ? availMap.get(p.product_id)! / 1000 : null,
        };
      });
      res.status(200).json({
        success: true,
        data: { shopName: tenant.shop_name, categories, products: enriched },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  storefront.get('/:tenantId/orders/:orderId', async (req, res, next) => {
    try {
      const tenantId = String(req.params.tenantId);
      const orderId = String(req.params.orderId);
      const order = await req.store.findOne<{
        order_id: string;
        fulfilment_type: string;
        payment_method: string;
        payment_status: string;
        total_paise: number;
        status: string;
        created_at: string;
      }>('online_orders', [
        { column: 'tenant_id', value: tenantId },
        { column: 'order_id', value: orderId },
      ]);
      if (!order) throw new AppError('NOT_FOUND', 'Order not found');
      res.status(200).json({
        success: true,
        data: {
          order_id: order.order_id,
          fulfilment_type: order.fulfilment_type,
          payment_method: order.payment_method,
          payment_status: order.payment_status,
          total_paise: order.total_paise,
          status: order.status,
          created_at: order.created_at,
        },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  storefront.post('/:tenantId/orders', validateBody(onlineOrderSchema), async (req, res, next) => {
    try {
      const tenantId = String(req.params.tenantId);
      const tenant = await req.store.findOne<{ status: string }>('tenants', [{ column: 'tenant_id', value: tenantId }]);
      if (!tenant || tenant.status === 'suspended') throw new AppError('NOT_FOUND', 'Shop storefront unavailable');
      const branch = await req.store.findOne<{ branch_id: string }>('branches', [
        { column: 'tenant_id', value: tenantId },
        { column: 'is_primary', value: true },
      ]);
      const input = req.body as z.infer<typeof onlineOrderSchema>;
      let totalPaise = 0;

      // Pre-flight stock check before mutating reserved_bps
      const checkedItems: Array<{ productId: string; qtyBps: number; name: string; unitPricePaise: number; lineTotalPaise: number }> = [];
      for (const item of input.items) {
        const product = await req.store.findOne<{ name: string; selling_price_paise: number }>('products', [
          { column: 'tenant_id', value: tenantId },
          { column: 'product_id', value: item.productId },
        ]);
        if (!product) throw new AppError('NOT_FOUND', `Product ${item.productId} not found`);
        const bal = await req.store.findOne<{ ROWID: string; on_hand_bps: number; reserved_bps: number }>('stock_balances', [
          { column: 'tenant_id', value: tenantId },
          { column: 'product_id', value: item.productId },
        ]);
        if (bal) {
          const avail = Number(bal.on_hand_bps) - Number(bal.reserved_bps);
          if (avail < item.qtyBps) {
            throw new AppError('CONFLICT', `Insufficient online stock for ${product.name}`);
          }
        }
        const lineTotalPaise = Math.round((Number(product.selling_price_paise) * item.qtyBps) / 1000);
        totalPaise = addPaise(totalPaise, lineTotalPaise);
        checkedItems.push({
          productId: item.productId,
          qtyBps: item.qtyBps,
          name: product.name,
          unitPricePaise: Number(product.selling_price_paise),
          lineTotalPaise,
        });
      }

      const safeName = input.customerName && input.customerName.length > 0 ? input.customerName : 'Walk-in Guest';
      const safeMobile = input.customerMobile && input.customerMobile.length > 0 ? input.customerMobile : 'N/A';

      for (const item of input.items) {
        const bal = await req.store.findOne<{ ROWID: string; reserved_bps: number }>('stock_balances', [
          { column: 'tenant_id', value: tenantId },
          { column: 'product_id', value: item.productId },
        ]);
        if (bal) {
          await req.store.updateByRowId('stock_balances', bal.ROWID, {
            reserved_bps: Number(bal.reserved_bps) + item.qtyBps,
            updated_at: nowIso(),
          });
        }
      }

      const orderId = makeId('ord');
      const now = nowIso();
      const order = await req.store.insertRow('online_orders', {
        order_id: orderId,
        tenant_id: tenantId,
        branch_id: branch?.branch_id ?? '',
        customer_name: safeName,
        customer_mobile: safeMobile,
        fulfilment_type: input.fulfilmentType,
        delivery_address: input.deliveryAddress ?? '',
        payment_method: input.paymentMethod,
        payment_status: input.paymentReference ? 'paid_unverified' : 'pending',
        payment_reference: input.paymentReference ?? '',
        notes: input.notes ?? '',
        items_json: JSON.stringify(checkedItems),
        total_paise: totalPaise,
        status: 'placed',
        created_at: now,
      });
      res.status(201).json({ success: true, data: { ...order, items: checkedItems }, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  // Authenticated shop staff access to online storefront orders
  integrations.get('/online-orders', requirePermission('sales.view'), async (req, res, next) => {
    try {
      const rows = await req.store.findMany('online_orders', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        orderBy: { column: 'created_at', direction: 'DESC' },
        limit: 100,
      });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  integrations.patch(
    '/online-orders/:orderId/status',
    requirePermission('pos.sell'),
    validateBody(z.object({ status: z.enum(['placed', 'confirmed', 'packed', 'ready', 'delivered', 'cancelled']), paymentStatus: z.enum(['pending', 'paid', 'paid_unverified', 'credit_due']).optional() })),
    async (req, res, next) => {
      try {
        const tenantId = req.auth!.tenantId;
        const order = await req.store.findOne<{
          ROWID: string;
          order_id: string;
          status: string;
          items_json: string;
          payment_method?: string;
          payment_status?: string;
          customer_mobile?: string;
          total_paise?: number;
        }>('online_orders', [
          { column: 'tenant_id', value: tenantId },
          { column: 'order_id', value: String(req.params.orderId) },
        ]);
        if (!order) throw new AppError('NOT_FOUND', 'Online order not found');
        const input = req.body as { status: string; paymentStatus?: string };
        let nextPaymentStatus = input.paymentStatus;
        // Release reserved stock & reverse any unpaid credit debit when cancelling
        if (input.status === 'cancelled' && order.status !== 'cancelled') {
          try {
            const items = JSON.parse(order.items_json || '[]') as Array<{ productId: string; qtyBps: number }>;
            for (const it of items) {
              const bal = await req.store.findOne<{ ROWID: string; reserved_bps: number }>('stock_balances', [
                { column: 'tenant_id', value: tenantId },
                { column: 'product_id', value: it.productId },
              ]);
              if (bal) {
                await req.store.updateByRowId('stock_balances', bal.ROWID, {
                  reserved_bps: Math.max(0, Number(bal.reserved_bps) - Number(it.qtyBps)),
                  updated_at: nowIso(),
                });
              }
            }
          } catch {
            // Keep cancellation resilient even if an item record was manually altered
          }

          if (order.payment_method === 'credit' && order.payment_status === 'credit_due' && order.customer_mobile && order.customer_mobile !== 'N/A') {
            const cust = await req.store.findOne<{ ROWID: string; customer_id: string; outstanding_paise: number }>('customers', [
              { column: 'tenant_id', value: tenantId },
              { column: 'mobile', value: order.customer_mobile },
            ]);
            const revAmt = Number(order.total_paise ?? 0);
            if (cust && revAmt > 0) {
              const nextDue = Math.max(0, Number(cust.outstanding_paise) - revAmt);
              await req.store.updateByRowId('customers', cust.ROWID, { outstanding_paise: nextDue });
              await req.store.insertRow('customer_credit_transactions', {
                ctx_id: makeId('ctx'),
                tenant_id: tenantId,
                customer_id: cust.customer_id,
                tx_type: 'reversal',
                amount_paise: -revAmt,
                balance_after_paise: nextDue,
                reference_id: order.order_id,
                reason: `Reversal for cancelled online credit order ${order.order_id}`,
                actor_user_id: req.auth!.userId,
                created_at: nowIso(),
              });
              nextPaymentStatus = 'reversed';
            }
          }
        }
        const updated = await req.store.updateByRowId('online_orders', order.ROWID, {
          status: input.status,
          ...(nextPaymentStatus ? { payment_status: nextPaymentStatus } : {}),
        });
        res.status(200).json({ success: true, data: updated, meta: { requestId: req.requestId } });
      } catch (err) {
        next(err);
      }
    },
  );

  return { subscriptions, integrations, storefront };
}
