import { Router } from 'express';
import { z } from 'zod';
import { SUPPORTED_LANGUAGES } from '@retail/shared';
import { requirePermission } from '../../middleware/rbac';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../lib/errors';
import { makeId, nowIso } from '../../lib/id';
import { clampPagination } from '../../lib/zcql';
import { recordAudit } from '../audit/service';

const categorySchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,24}$/),
  name: z.string().trim().min(2).max(120),
  parentId: z.string().trim().max(64).optional(),
});

const translationItemSchema = z.object({
  languageCode: z.enum(SUPPORTED_LANGUAGES),
  productName: z.string().trim().min(1).max(190),
  searchAliases: z.string().trim().max(255).optional(),
  isVerified: z.boolean().default(true),
});

const safeImageUrlSchema = z
  .string()
  .trim()
  .max(9500)
  .refine(
    (val) =>
      val === '' ||
      val.startsWith('https://') ||
      val.startsWith('http://') ||
      val.startsWith('data:image/jpeg;base64,') ||
      val.startsWith('data:image/png;base64,') ||
      val.startsWith('data:image/webp;base64,') ||
      val.startsWith('data:image/svg+xml'),
    'Image must be an http(s) URL or a compact PNG/JPEG/WebP/SVG data URL',
  );

const createProductSchema = z.object({
  sku: z.string().trim().toUpperCase().min(2).max(64),
  barcode: z.string().trim().max(64).optional(),
  name: z.string().trim().min(1).max(190),
  description: z.string().trim().max(2000).optional(),
  imageUrl: safeImageUrlSchema.optional(),
  categoryId: z.string().trim().max(64).optional(),
  brand: z.string().trim().max(100).optional(),
  productType: z.enum(['standard', 'grocery', 'perishable', 'weighted', 'service']).default('grocery'),
  unit: z.string().trim().min(1).max(24).default('pcs'),
  hsnCode: z.string().trim().max(20).optional(),
  gstRateBps: z.number().int().min(0).max(2800).default(0),
  taxInclusive: z.boolean().default(true),
  purchasePricePaise: z.number().int().min(0),
  sellingPricePaise: z.number().int().min(0),
  wholesalePricePaise: z.number().int().min(0).optional(),
  mrpPaise: z.number().int().min(0).optional(),
  minSellingPricePaise: z.number().int().min(0).optional(),
  reorderLevel: z.number().int().min(0).default(5),
  maxStock: z.number().int().min(0).default(0),
  batchTracking: z.boolean().default(false),
  expiryTracking: z.boolean().default(false),
  weightTracking: z.boolean().default(false),
  translations: z.array(translationItemSchema).optional(),
  extraBarcodes: z.array(z.string().trim().min(2).max(80)).optional(),
});

export function createProductsRouter(): Router {
  const router = Router();

  router.get('/categories', requirePermission('products.view'), async (req, res, next) => {
    try {
      const rows = await req.store.findMany('product_categories', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        limit: 200,
      });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/categories', requirePermission('products.create'), validateBody(categorySchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof categorySchema>;
      const created = await req.store.insertRow('product_categories', {
        category_id: makeId('cat'),
        tenant_id: req.auth!.tenantId,
        tenant_key: `${req.auth!.tenantId}::${input.code}`,
        name: input.name,
        parent_id: input.parentId ?? '',
        status: 'active',
        created_at: nowIso(),
      });
      res.status(201).json({ success: true, data: created, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  // Multilingual search & list
  router.get('/', requirePermission('products.view'), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const { page, limit, offset } = clampPagination(req.query.page, req.query.limit);
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const lang = typeof req.query.lang === 'string' ? req.query.lang : '';

      const [products, translations, barcodes] = await Promise.all([
        req.store.findMany<{ product_id: string; sku: string; barcode?: string; name: string; status: string }>('products', {
          where: [{ column: 'tenant_id', value: tenantId }],
          orderBy: { column: 'name', direction: 'ASC' },
          limit: 300,
        }),
        req.store.findMany<{ product_id: string; language_code: string; product_name: string; search_aliases?: string }>('product_translations', {
          where: [{ column: 'tenant_id', value: tenantId }],
          limit: 300,
        }),
        req.store.findMany<{ product_id: string; barcode: string }>('product_barcodes', {
          where: [{ column: 'tenant_id', value: tenantId }],
          limit: 300,
        }),
      ]);

      const transByProduct = new Map<string, typeof translations>();
      for (const tr of translations) {
        const list = transByProduct.get(tr.product_id) ?? [];
        list.push(tr);
        transByProduct.set(tr.product_id, list);
      }

      const barByProduct = new Map<string, string[]>();
      for (const br of barcodes) {
        const list = barByProduct.get(br.product_id) ?? [];
        list.push(br.barcode);
        barByProduct.set(br.product_id, list);
      }

      const filtered = products
        .filter((p) => p.status !== 'archived')
        .filter((p) => {
          if (!q) return true;
          const trs = transByProduct.get(p.product_id) ?? [];
          const bars = barByProduct.get(p.product_id) ?? [];
          return (
            p.name.toLowerCase().includes(q) ||
            p.sku.toLowerCase().includes(q) ||
            (p.barcode ?? '').toLowerCase().includes(q) ||
            bars.some((b) => b.toLowerCase().includes(q)) ||
            trs.some((tr) => tr.product_name.toLowerCase().includes(q) || (tr.search_aliases ?? '').toLowerCase().includes(q))
          );
        })
        .map((p) => {
          const trs = transByProduct.get(p.product_id) ?? [];
          const preferred = lang ? trs.find((t) => t.language_code === lang) : undefined;
          return {
            ...p,
            display_name: preferred?.product_name ?? p.name,
            translations: trs,
            barcodes: barByProduct.get(p.product_id) ?? [],
          };
        });

      const paged = filtered.slice(offset, offset + limit);
      res.status(200).json({
        success: true,
        data: paged,
        meta: { requestId: req.requestId, page, limit, total: filtered.length },
      });
    } catch (err) {
      next(err);
    }
  });

  // Barcode lookup (supports exact barcode across product_barcodes)
  router.get('/by-barcode/:barcode', requirePermission('products.view'), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const code = String(req.params.barcode).trim();
      const mapRow = await req.store.findOne<{ product_id: string }>('product_barcodes', [
        { column: 'tenant_key', value: `${tenantId}::${code}` },
      ]);
      const product = mapRow
        ? await req.store.findOne<{ product_id: string }>('products', [{ column: 'tenant_id', value: tenantId }, { column: 'product_id', value: mapRow.product_id }])
        : await req.store.findOne<{ product_id: string }>('products', [{ column: 'tenant_id', value: tenantId }, { column: 'barcode', value: code }]);
      if (!product) throw new AppError('NOT_FOUND', `No product found for barcode ${code}`);
      const translations = await req.store.findMany('product_translations', {
        where: [{ column: 'tenant_id', value: tenantId }, { column: 'product_id', value: product.product_id }],
        limit: 20,
      });
      res.status(200).json({ success: true, data: { ...product, translations }, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', requirePermission('products.create'), validateBody(createProductSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof createProductSchema>;
      const tenantId = req.auth!.tenantId;
      const now = nowIso();
      const productId = makeId('prd');

      const created = await req.store.insertRow('products', {
        product_id: productId,
        tenant_id: tenantId,
        tenant_key: `${tenantId}::${input.sku}`,
        sku: input.sku,
        barcode: input.barcode ?? '',
        name: input.name,
        description: input.description ?? '',
        image_url: input.imageUrl ?? '',
        category_id: input.categoryId ?? '',
        brand: input.brand ?? '',
        product_type: input.productType,
        unit: input.unit,
        hsn_code: input.hsnCode ?? '',
        gst_rate_bps: input.gstRateBps,
        tax_inclusive: input.taxInclusive,
        purchase_price_paise: input.purchasePricePaise,
        selling_price_paise: input.sellingPricePaise,
        wholesale_price_paise: input.wholesalePricePaise ?? 0,
        mrp_paise: input.mrpPaise ?? input.sellingPricePaise,
        min_selling_price_paise: input.minSellingPricePaise ?? 0,
        reorder_level: input.reorderLevel,
        max_stock: input.maxStock,
        batch_tracking: input.batchTracking,
        expiry_tracking: input.expiryTracking,
        weight_tracking: input.weightTracking,
        status: 'active',
        version: 1,
        created_at: now,
        updated_at: now,
      });

      const translations = input.translations ?? [];
      for (const tr of translations) {
        await req.store.insertRow('product_translations', {
          translation_id: makeId('ptr'),
          tenant_id: tenantId,
          tenant_key: `${tenantId}::${productId}::${tr.languageCode}`,
          product_id: productId,
          language_code: tr.languageCode,
          product_name: tr.productName,
          search_aliases: tr.searchAliases ?? '',
          is_verified: tr.isVerified,
          updated_at: now,
        });
      }

      const allBarcodes = new Set([
        ...(input.barcode ? [input.barcode] : []),
        ...(input.extraBarcodes ?? []),
      ]);
      for (const code of allBarcodes) {
        await req.store.insertRow('product_barcodes', {
          barcode_id: makeId('bar'),
          tenant_id: tenantId,
          tenant_key: `${tenantId}::${code}`,
          product_id: productId,
          barcode: code,
          label: code === input.barcode ? 'Primary' : 'Alias',
          created_at: now,
        });
      }

      await recordAudit(req, {
        tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'product.created',
        entityType: 'product',
        entityId: productId,
        afterState: { sku: input.sku, name: input.name, sellingPricePaise: input.sellingPricePaise },
      });

      res.status(201).json({ success: true, data: { ...created, translations }, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  // Export products as formula-safe CSV
  router.get('/export.csv', requirePermission('reports.export'), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const rows = await req.store.findMany<{
        sku: string;
        barcode?: string;
        name: string;
        unit: string;
        gst_rate_bps: number;
        purchase_price_paise: number;
        selling_price_paise: number;
        mrp_paise: number;
        status: string;
      }>('products', { where: [{ column: 'tenant_id', value: tenantId }], limit: 300 });

      const safe = (v: unknown) => {
        const s = String(v ?? '');
        const clean = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
        return `"${clean.replace(/"/g, '""')}"`;
      };
      const csv = [
        'sku,barcode,name,unit,gst_percent,purchase_inr,selling_inr,mrp_inr,status',
        ...rows.map((p) =>
          [
            safe(p.sku),
            safe(p.barcode),
            safe(p.name),
            safe(p.unit),
            (Number(p.gst_rate_bps) / 100).toFixed(2),
            (Number(p.purchase_price_paise) / 100).toFixed(2),
            (Number(p.selling_price_paise) / 100).toFixed(2),
            (Number(p.mrp_paise) / 100).toFixed(2),
            safe(p.status),
          ].join(','),
        ),
      ].join('\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="products-catalog.csv"');
      res.status(200).send(csv);
    } catch (err) {
      next(err);
    }
  });

  // Bulk import products (atomic validation per item with summary)
  router.post(
    '/bulk-import',
    requirePermission('products.create'),
    validateBody(z.object({ items: z.array(createProductSchema).min(1).max(200) })),
    async (req, res, next) => {
      try {
        const tenantId = req.auth!.tenantId;
        const { items } = req.body as { items: Array<z.infer<typeof createProductSchema>> };
        const now = nowIso();
        const created: string[] = [];
        const skipped: Array<{ sku: string; reason: string }> = [];

        for (const item of items) {
          const exists = await req.store.findOne('products', [
            { column: 'tenant_key', value: `${tenantId}::${item.sku}` },
          ]);
          if (exists) {
            skipped.push({ sku: item.sku, reason: 'SKU already exists' });
            continue;
          }
          const productId = makeId('prd');
          await req.store.insertRow('products', {
            product_id: productId,
            tenant_id: tenantId,
            tenant_key: `${tenantId}::${item.sku}`,
            sku: item.sku,
            barcode: item.barcode ?? '',
            name: item.name,
            description: item.description ?? '',
            image_url: item.imageUrl ?? '',
            category_id: item.categoryId ?? '',
            brand: item.brand ?? '',
            product_type: item.productType,
            unit: item.unit,
            hsn_code: item.hsnCode ?? '',
            gst_rate_bps: item.gstRateBps,
            tax_inclusive: item.taxInclusive,
            purchase_price_paise: item.purchasePricePaise,
            selling_price_paise: item.sellingPricePaise,
            wholesale_price_paise: item.wholesalePricePaise ?? 0,
            mrp_paise: item.mrpPaise ?? item.sellingPricePaise,
            min_selling_price_paise: item.minSellingPricePaise ?? 0,
            reorder_level: item.reorderLevel,
            max_stock: item.maxStock,
            batch_tracking: item.batchTracking,
            expiry_tracking: item.expiryTracking,
            weight_tracking: item.weightTracking,
            status: 'active',
            version: 1,
            created_at: now,
            updated_at: now,
          });
          for (const tr of item.translations ?? []) {
            await req.store.insertRow('product_translations', {
              translation_id: makeId('ptr'),
              tenant_id: tenantId,
              tenant_key: `${tenantId}::${productId}::${tr.languageCode}`,
              product_id: productId,
              language_code: tr.languageCode,
              product_name: tr.productName,
              search_aliases: tr.searchAliases ?? '',
              is_verified: tr.isVerified,
              updated_at: now,
            });
          }
          if (item.barcode) {
            await req.store.insertRow('product_barcodes', {
              barcode_id: makeId('bar'),
              tenant_id: tenantId,
              tenant_key: `${tenantId}::${item.barcode}`,
              product_id: productId,
              barcode: item.barcode,
              label: 'Primary',
              created_at: now,
            });
          }
          created.push(productId);
        }

        await recordAudit(req, {
          tenantId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.roleCode,
          action: 'product.bulk_imported',
          entityType: 'product',
          entityId: tenantId,
          afterState: { imported: created.length, skipped: skipped.length },
        });

        res.status(201).json({
          success: true,
          data: { importedCount: created.length, skippedCount: skipped.length, productIds: created, skipped },
          meta: { requestId: req.requestId },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // Update product
  router.patch(
    '/:productId',
    requirePermission('products.edit'),
    validateBody(
      z.object({
        name: z.string().trim().min(1).max(190).optional(),
        barcode: z.string().trim().max(64).optional(),
        description: z.string().trim().max(2000).optional(),
        imageUrl: safeImageUrlSchema.optional(),
        categoryId: z.string().trim().max(64).optional(),
        productType: z.enum(['standard', 'grocery', 'perishable', 'weighted', 'service']).optional(),
        unit: z.string().trim().min(1).max(24).optional(),
        hsnCode: z.string().trim().max(20).optional(),
        taxInclusive: z.boolean().optional(),
        sellingPricePaise: z.number().int().min(0).optional(),
        purchasePricePaise: z.number().int().min(0).optional(),
        wholesalePricePaise: z.number().int().min(0).optional(),
        mrpPaise: z.number().int().min(0).optional(),
        minSellingPricePaise: z.number().int().min(0).optional(),
        gstRateBps: z.number().int().min(0).max(2800).optional(),
        reorderLevel: z.number().int().min(0).optional(),
        maxStock: z.number().int().min(0).optional(),
        batchTracking: z.boolean().optional(),
        expiryTracking: z.boolean().optional(),
        weightTracking: z.boolean().optional(),
        brand: z.string().trim().max(100).optional(),
      }),
    ),
    async (req, res, next) => {
      try {
        const tenantId = req.auth!.tenantId;
        const productId = String(req.params.productId);
        const existing = await req.store.findOne<{ ROWID: string; version: number; selling_price_paise: number }>('products', [
          { column: 'tenant_id', value: tenantId },
          { column: 'product_id', value: productId },
        ]);
        if (!existing) throw new AppError('NOT_FOUND', 'Product not found');
        const input = req.body as Record<string, number | string | boolean | undefined>;
        const updated = await req.store.updateByRowId('products', existing.ROWID, {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.barcode !== undefined ? { barcode: input.barcode } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.imageUrl !== undefined ? { image_url: input.imageUrl } : {}),
          ...(input.categoryId !== undefined ? { category_id: input.categoryId } : {}),
          ...(input.productType !== undefined ? { product_type: input.productType } : {}),
          ...(input.unit !== undefined ? { unit: input.unit } : {}),
          ...(input.hsnCode !== undefined ? { hsn_code: input.hsnCode } : {}),
          ...(input.taxInclusive !== undefined ? { tax_inclusive: input.taxInclusive } : {}),
          ...(input.sellingPricePaise !== undefined ? { selling_price_paise: input.sellingPricePaise } : {}),
          ...(input.purchasePricePaise !== undefined ? { purchase_price_paise: input.purchasePricePaise } : {}),
          ...(input.wholesalePricePaise !== undefined ? { wholesale_price_paise: input.wholesalePricePaise } : {}),
          ...(input.mrpPaise !== undefined ? { mrp_paise: input.mrpPaise } : {}),
          ...(input.minSellingPricePaise !== undefined ? { min_selling_price_paise: input.minSellingPricePaise } : {}),
          ...(input.gstRateBps !== undefined ? { gst_rate_bps: input.gstRateBps } : {}),
          ...(input.reorderLevel !== undefined ? { reorder_level: input.reorderLevel } : {}),
          ...(input.maxStock !== undefined ? { max_stock: input.maxStock } : {}),
          ...(input.batchTracking !== undefined ? { batch_tracking: input.batchTracking } : {}),
          ...(input.expiryTracking !== undefined ? { expiry_tracking: input.expiryTracking } : {}),
          ...(input.weightTracking !== undefined ? { weight_tracking: input.weightTracking } : {}),
          ...(input.brand !== undefined ? { brand: input.brand } : {}),
          version: Number(existing.version ?? 1) + 1,
          updated_at: nowIso(),
        });
        await recordAudit(req, {
          tenantId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.roleCode,
          action: 'product.updated',
          entityType: 'product',
          entityId: productId,
          beforeState: { sellingPricePaise: existing.selling_price_paise },
          afterState: input,
        });
        res.status(200).json({ success: true, data: updated, meta: { requestId: req.requestId } });
      } catch (err) {
        next(err);
      }
    },
  );

  // Archive product (never hard-delete products referenced by sales history)
  router.post('/:productId/archive', requirePermission('products.archive'), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const productId = String(req.params.productId);
      const existing = await req.store.findOne<{ ROWID: string }>('products', [
        { column: 'tenant_id', value: tenantId },
        { column: 'product_id', value: productId },
      ]);
      if (!existing) throw new AppError('NOT_FOUND', 'Product not found');
      const updated = await req.store.updateByRowId('products', existing.ROWID, {
        status: 'archived',
        updated_at: nowIso(),
      });
      await recordAudit(req, {
        tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'product.archived',
        entityType: 'product',
        entityId: productId,
      });
      res.status(200).json({ success: true, data: updated, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.put('/:productId/translations', requirePermission('products.edit'), validateBody(z.object({ translations: z.array(translationItemSchema).min(1) })), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const productId = String(req.params.productId);
      const product = await req.store.findOne('products', [
        { column: 'tenant_id', value: tenantId },
        { column: 'product_id', value: productId },
      ]);
      if (!product) throw new AppError('NOT_FOUND', 'Product not found');

      const { translations } = req.body as { translations: Array<z.infer<typeof translationItemSchema>> };
      const now = nowIso();
      for (const tr of translations) {
        const tenantKey = `${tenantId}::${productId}::${tr.languageCode}`;
        const existing = await req.store.findOne<{ ROWID: string }>('product_translations', [
          { column: 'tenant_key', value: tenantKey },
        ]);
        if (existing) {
          await req.store.updateByRowId('product_translations', existing.ROWID, {
            product_name: tr.productName,
            search_aliases: tr.searchAliases ?? '',
            is_verified: tr.isVerified,
            updated_at: now,
          });
        } else {
          await req.store.insertRow('product_translations', {
            translation_id: makeId('ptr'),
            tenant_id: tenantId,
            tenant_key: tenantKey,
            product_id: productId,
            language_code: tr.languageCode,
            product_name: tr.productName,
            search_aliases: tr.searchAliases ?? '',
            is_verified: tr.isVerified,
            updated_at: now,
          });
        }
      }
      res.status(200).json({ success: true, data: { productId, updated: translations.length }, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
