import React, { useCallback, useEffect, useState } from 'react';
import { Archive, Barcode, Download, Edit3, Plus, Upload } from 'lucide-react';
import { apiDownloadFile, apiRequest, ApiClientError } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useI18n } from '../contexts/I18nContext';
import { Alert, Badge, Button, Card, Input, Modal, ProductThumb, Select } from '../components/ui';

interface Category {
  category_id: string;
  name: string;
}

interface Product {
  product_id: string;
  sku: string;
  barcode?: string;
  name: string;
  display_name: string;
  description?: string;
  image_url?: string;
  category_id?: string;
  brand?: string;
  product_type?: string;
  unit: string;
  hsn_code?: string;
  gst_rate_bps: number;
  tax_inclusive?: boolean;
  selling_price_paise: number;
  purchase_price_paise: number;
  wholesale_price_paise?: number;
  mrp_paise?: number;
  min_selling_price_paise?: number;
  reorder_level?: number;
  max_stock?: number;
  batch_tracking?: boolean;
  expiry_tracking?: boolean;
  weight_tracking?: boolean;
  translations: Array<{ language_code: string; product_name: string }>;
}

interface StockBalance {
  product_id: string;
  on_hand_bps: number;
}

const emptyForm = {
  sku: '',
  barcode: '',
  name: '',
  tamilName: '',
  hindiName: '',
  teluguName: '',
  malayalamName: '',
  kannadaName: '',
  brand: '',
  categoryId: '',
  productType: 'grocery',
  unit: 'kg',
  hsnCode: '',
  description: '',
  imageUrl: '',
  purchaseInr: '',
  sellingInr: '',
  wholesaleInr: '',
  mrpInr: '',
  minSellingInr: '',
  gstPercent: '5',
  taxInclusive: true,
  reorderLevel: '5',
  batchTracking: false,
  expiryTracking: false,
  weightTracking: false,
};

async function compressImageToDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const maxDim = 180;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  let quality = 0.72;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while (dataUrl.length > 9000 && quality > 0.25) {
    quality -= 0.12;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  if (dataUrl.length > 9400) {
    throw new Error('Image is still too large after compression. Please paste a direct https:// image URL instead.');
  }
  return dataUrl;
}

export const ProductsPage: React.FC = () => {
  const { hasPermission } = useAuth();
  const { t, lang } = useI18n();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [stockMap, setStockMap] = useState<Map<string, number>>(new Map());
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [barcodeTarget, setBarcodeTarget] = useState<Product | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState('SKU,Name,TamilName,Unit,PurchaseINR,SellingINR,GST\nDAL-1KG,Toor Dal 1kg,துவரம் பருப்பு 1கிலோ,kg,120,150,5');
  const [newCatName, setNewCatName] = useState('');
  const [form, setForm] = useState(emptyForm);

  const load = useCallback(async (q = '') => {
    try {
      const [pRes, cRes, bRes] = await Promise.all([
        apiRequest<Product[]>(`/products?q=${encodeURIComponent(q)}&lang=${lang}&limit=200`),
        apiRequest<Category[]>('/products/categories').catch(() => ({ data: [] as Category[] })),
        apiRequest<StockBalance[]>('/inventory/balances').catch(() => ({ data: [] as StockBalance[] })),
      ]);
      setProducts(pRes.data);
      setCategories(cRes.data);
      const map = new Map<string, number>();
      for (const b of bRes.data) {
        map.set(b.product_id, (map.get(b.product_id) ?? 0) + Number(b.on_hand_bps));
      }
      setStockMap(map);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load products');
    }
  }, [lang]);

  useEffect(() => {
    void load(search);
  }, [load]);

  function openEdit(p: Product) {
    const tr = (code: string) => p.translations.find((x) => x.language_code === code)?.product_name ?? '';
    setEditing(p);
    setForm({
      sku: p.sku,
      barcode: p.barcode ?? '',
      name: p.name,
      tamilName: tr('ta'),
      hindiName: tr('hi'),
      teluguName: tr('te'),
      malayalamName: tr('ml'),
      kannadaName: tr('kn'),
      brand: p.brand ?? '',
      categoryId: p.category_id ?? '',
      productType: p.product_type ?? 'grocery',
      unit: p.unit,
      hsnCode: p.hsn_code ?? '',
      description: p.description ?? '',
      imageUrl: p.image_url ?? '',
      purchaseInr: String(Number(p.purchase_price_paise || 0) / 100),
      sellingInr: String(Number(p.selling_price_paise || 0) / 100),
      wholesaleInr: p.wholesale_price_paise ? String(Number(p.wholesale_price_paise) / 100) : '',
      mrpInr: p.mrp_paise ? String(Number(p.mrp_paise) / 100) : '',
      minSellingInr: p.min_selling_price_paise ? String(Number(p.min_selling_price_paise) / 100) : '',
      gstPercent: String(Number(p.gst_rate_bps || 0) / 100),
      taxInclusive: Boolean(p.tax_inclusive ?? true),
      reorderLevel: String(p.reorder_level ?? 5),
      batchTracking: Boolean(p.batch_tracking),
      expiryTracking: Boolean(p.expiry_tracking),
      weightTracking: Boolean(p.weight_tracking),
    });
    setShowCreate(true);
  }

  async function handleImagePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setForm((prev) => ({ ...prev, imageUrl: dataUrl }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed');
    }
  }

  async function handleAddCategory() {
    if (!newCatName.trim()) return;
    setError(null);
    try {
      const code = newCatName.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 20) || 'CAT';
      await apiRequest('/products/categories', { method: 'POST', body: { code, name: newCatName.trim() } });
      setNewCatName('');
      await load(search);
      setInfo('Category added.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create category');
    }
  }

  function buildTranslations() {
    const items: Array<{ languageCode: string; productName: string; isVerified: boolean }> = [];
    if (form.tamilName.trim()) items.push({ languageCode: 'ta', productName: form.tamilName.trim(), isVerified: true });
    if (form.hindiName.trim()) items.push({ languageCode: 'hi', productName: form.hindiName.trim(), isVerified: true });
    if (form.teluguName.trim()) items.push({ languageCode: 'te', productName: form.teluguName.trim(), isVerified: true });
    if (form.malayalamName.trim()) items.push({ languageCode: 'ml', productName: form.malayalamName.trim(), isVerified: true });
    if (form.kannadaName.trim()) items.push({ languageCode: 'kn', productName: form.kannadaName.trim(), isVerified: true });
    return items;
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    const translations = buildTranslations();
    const payload = {
      barcode: form.barcode || undefined,
      name: form.name,
      description: form.description || '',
      imageUrl: form.imageUrl || '',
      categoryId: form.categoryId || undefined,
      brand: form.brand || undefined,
      productType: form.productType,
      unit: form.unit,
      hsnCode: form.hsnCode || undefined,
      gstRateBps: Math.round(Number(form.gstPercent || 0) * 100),
      taxInclusive: form.taxInclusive,
      purchasePricePaise: Math.round(Number(form.purchaseInr || 0) * 100),
      sellingPricePaise: Math.round(Number(form.sellingInr || 0) * 100),
      wholesalePricePaise: form.wholesaleInr ? Math.round(Number(form.wholesaleInr) * 100) : 0,
      mrpPaise: form.mrpInr ? Math.round(Number(form.mrpInr) * 100) : Math.round(Number(form.sellingInr || 0) * 100),
      minSellingPricePaise: form.minSellingInr ? Math.round(Number(form.minSellingInr) * 100) : 0,
      reorderLevel: Math.max(0, Math.round(Number(form.reorderLevel || 5))),
      batchTracking: form.batchTracking,
      expiryTracking: form.expiryTracking,
      weightTracking: form.weightTracking,
    };

    try {
      if (editing) {
        await apiRequest(`/products/${editing.product_id}`, { method: 'PATCH', body: payload });
        if (translations.length > 0) {
          await apiRequest(`/products/${editing.product_id}/translations`, { method: 'PUT', body: { translations } });
        }
        setProducts((prev) =>
          prev.map((item) =>
            item.product_id === editing.product_id
              ? {
                  ...item,
                  name: payload.name,
                  barcode: payload.barcode,
                  description: payload.description,
                  image_url: payload.imageUrl,
                  brand: payload.brand,
                  unit: payload.unit,
                  selling_price_paise: payload.sellingPricePaise,
                  purchase_price_paise: payload.purchasePricePaise,
                  wholesale_price_paise: payload.wholesalePricePaise,
                  mrp_paise: payload.mrpPaise,
                  gst_rate_bps: payload.gstRateBps,
                }
              : item,
          ),
        );
        setInfo(`Updated ${form.name}`);
      } else {
        await apiRequest('/products', {
          method: 'POST',
          body: { ...payload, sku: form.sku, translations },
        });
        setInfo(`Created ${form.name}`);
      }
      setShowCreate(false);
      setEditing(null);
      setForm(emptyForm);
      await load(search);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to save product');
    }
  }

  async function archiveProduct(p: Product) {
    if (!window.confirm(`Archive "${p.name}"? Sales history will be preserved.`)) return;
    setError(null);
    try {
      await apiRequest(`/products/${p.product_id}/archive`, { method: 'POST' });
      setInfo(`Archived ${p.name}`);
      await load(search);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Archive failed');
    }
  }

  async function handleExportCsv() {
    setError(null);
    try {
      await apiDownloadFile('/products/export.csv', 'products-catalog.csv');
      setInfo('Products CSV exported.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV export failed');
    }
  }

  async function handleBulkImport() {
    setError(null);
    const lines = importText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) {
      setError('Paste a CSV header row plus at least 1 product row.');
      return;
    }
    const items = lines.slice(1).map((line) => {
      const [sku, name, tamilName, unit, purchaseInr, sellingInr, gst] = line.split(',').map((s) => (s ?? '').trim());
      return {
        sku: sku || `SKU-${Date.now().toString(36).toUpperCase()}`,
        name: name || sku,
        unit: unit || 'pcs',
        purchasePricePaise: Math.round(Number(purchaseInr || 0) * 100),
        sellingPricePaise: Math.round(Number(sellingInr || 0) * 100),
        gstRateBps: Math.round(Number(gst || 0) * 100),
        translations: tamilName ? [{ languageCode: 'ta', productName: tamilName, isVerified: true }] : [],
      };
    });
    try {
      const res = await apiRequest<{ importedCount: number; skippedCount: number }>('/products/bulk-import', {
        method: 'POST',
        body: { items },
      });
      setInfo(`Bulk import complete: ${res.data.importedCount} imported, ${res.data.skippedCount} skipped.`);
      setShowImport(false);
      await load(search);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Bulk import failed');
    }
  }

  const visibleProducts = products.filter((p) => !catFilter || p.category_id === catFilter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-slate-900">{t.products.title}</h1>
        <div className="flex flex-wrap gap-2">
          {hasPermission('products.create') && (
            <>
              <Button onClick={() => { setEditing(null); setForm(emptyForm); setShowCreate(true); }}>
                <Plus className="h-4 w-4" /> {t.products.addBtn}
              </Button>
              <Button variant="secondary" onClick={() => setShowImport(true)}>
                <Upload className="h-4 w-4" /> {lang === 'ta' ? 'CSV இறக்குமதி' : 'Import CSV'}
              </Button>
            </>
          )}
          <Button variant="secondary" onClick={() => void handleExportCsv()}>
            <Download className="h-4 w-4" /> {lang === 'ta' ? 'CSV ஏற்றுமதி' : 'Export CSV'}
          </Button>
        </div>
      </div>

      {error && <Alert tone="error">{error}</Alert>}
      {info && <Alert tone="success">{info}</Alert>}

      <Card className="flex flex-wrap items-end justify-between gap-3 p-4">
        <form onSubmit={(e) => { e.preventDefault(); void load(search); }} className="flex flex-wrap items-end gap-2">
          <Input placeholder={t.products.searchPlaceholder} value={search} onChange={(e) => setSearch(e.target.value)} className="w-72" />
          <Select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className="w-44">
            <option value="">{lang === 'ta' ? 'அனைத்து வகைகள்' : 'All Categories'}</option>
            {categories.map((c) => <option key={c.category_id} value={c.category_id}>{c.name}</option>)}
          </Select>
          <Button type="submit" variant="secondary">{t.products.searchBtn}</Button>
        </form>
        {hasPermission('products.create') && (
          <div className="flex items-end gap-2">
            <Input placeholder={lang === 'ta' ? 'புதிய வகை...' : 'New category...'} value={newCatName} onChange={(e) => setNewCatName(e.target.value)} className="w-44" />
            <Button variant="secondary" onClick={() => void handleAddCategory()}>{lang === 'ta' ? '+ வகை' : '+ Category'}</Button>
          </div>
        )}
      </Card>

      <Card className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
            <tr>
              <th className="px-4 py-3">{lang === 'ta' ? 'படம்' : 'Image'}</th>
              <th className="px-4 py-3">{t.products.colSku}</th>
              <th className="px-4 py-3">{t.products.colProduct}</th>
              <th className="px-4 py-3">{lang === 'ta' ? 'இருப்பு' : 'Stock'}</th>
              <th className="px-4 py-3">{t.products.colSelling}</th>
              <th className="px-4 py-3">{t.products.colGst}</th>
              <th className="px-4 py-3">{t.common.actions}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibleProducts.map((p) => {
              const onHand = (stockMap.get(p.product_id) ?? 0) / 1000;
              const isLow = onHand <= Number(p.reorder_level ?? 5);
              return (
                <tr key={p.product_id}>
                  <td className="px-4 py-3">
                    <ProductThumb src={p.image_url} name={p.name} className="h-11 w-11" />
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-mono text-xs font-semibold">{p.sku}</div>
                    {p.barcode && <div className="font-mono text-[11px] text-slate-400">{p.barcode}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{lang === 'ta' ? (p.display_name || p.name) : p.name}</div>
                    {p.brand && <div className="text-[11px] text-slate-500">{p.brand} · {p.product_type}</div>}
                    <div className="mt-1 flex flex-wrap gap-1">
                      {p.translations.map((tr) => (
                        <Badge key={tr.language_code} tone="indigo">{tr.language_code}: {tr.product_name}</Badge>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={isLow ? 'amber' : 'green'}>{onHand} {p.unit}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold">₹{(Number(p.selling_price_paise) / 100).toFixed(2)}</div>
                    {Number(p.mrp_paise ?? 0) > Number(p.selling_price_paise) && (
                      <div className="text-[11px] text-slate-400 line-through">MRP ₹{(Number(p.mrp_paise) / 100).toFixed(2)}</div>
                    )}
                    {Number(p.wholesale_price_paise ?? 0) > 0 && (
                      <div className="text-[11px] text-indigo-600">WS ₹{(Number(p.wholesale_price_paise) / 100).toFixed(2)}</div>
                    )}
                  </td>
                  <td className="px-4 py-3"><Badge>{Number(p.gst_rate_bps) / 100}%</Badge></td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      <Button variant="secondary" aria-label={`Print barcode for ${p.name}`} onClick={() => setBarcodeTarget(p)} className="px-2 py-1 text-xs" title="Barcode Label">
                        <Barcode className="h-3.5 w-3.5" />
                      </Button>
                      {hasPermission('products.edit') && (
                        <Button variant="secondary" aria-label={`Edit ${p.name}`} onClick={() => openEdit(p)} className="px-2 py-1 text-xs">
                          <Edit3 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      {hasPermission('products.archive') && (
                        <Button variant="secondary" aria-label={`Archive ${p.name}`} onClick={() => void archiveProduct(p)} className="px-2 py-1 text-xs text-rose-600">
                          <Archive className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {visibleProducts.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">{t.products.empty}</td></tr>
            )}
          </tbody>
        </table>
      </Card>

      <Modal
        open={showCreate}
        title={editing ? `${lang === 'ta' ? 'பொருள் திருத்து' : 'Edit Product'} — ${editing.sku}` : t.products.addTitle}
        onClose={() => { setShowCreate(false); setEditing(null); }}
        maxWidth="max-w-3xl"
      >
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <ProductThumb src={form.imageUrl} name={form.name || 'Product'} className="h-20 w-20" />
            <div className="min-w-0 flex-1 space-y-2">
              <Input
                label={lang === 'ta' ? 'பொருள் பட இணைப்பு (Image URL)' : 'Product Image URL (https://...)'}
                value={form.imageUrl}
                onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                placeholder="https://example.com/product.jpg"
              />
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <label className="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-1 font-medium hover:bg-slate-100">
                  {lang === 'ta' ? 'படம் பதிவேற்று (Upload Photo)' : 'Upload Photo'}
                  <input type="file" accept="image/*" onChange={(e) => void handleImagePick(e)} className="hidden" />
                </label>
                {form.imageUrl && (
                  <button type="button" onClick={() => setForm({ ...form, imageUrl: '' })} className="text-rose-600 hover:underline">
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <Input label={t.products.sku} value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value.toUpperCase() })} placeholder="RICE-1KG" disabled={Boolean(editing)} required />
            <Input label={t.products.barcode} value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} placeholder="8901234567890" />
            <Input label="HSN Code" value={form.hsnCode} onChange={(e) => setForm({ ...form, hsnCode: e.target.value })} placeholder="1006" />
            <Input label={t.products.nameEn} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Aachi Chilli Powder" required />
            <Input label={t.products.nameTa} value={form.tamilName} onChange={(e) => setForm({ ...form, tamilName: e.target.value })} placeholder="ஆச்சி மிளகாய் தூள்" />
            <Input label="Brand" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} placeholder="Aachi" />
            <Select label="Category" value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
              <option value="">Uncategorized</option>
              {categories.map((c) => <option key={c.category_id} value={c.category_id}>{c.name}</option>)}
            </Select>
            <Select label="Product Type" value={form.productType} onChange={(e) => setForm({ ...form, productType: e.target.value })}>
              <option value="grocery">Grocery</option>
              <option value="standard">Standard</option>
              <option value="perishable">Perishable</option>
              <option value="weighted">Weighted</option>
              <option value="service">Service (no stock)</option>
            </Select>
            <Input label={t.products.unit} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} required />
            <Input label={t.products.purchasePrice} type="number" step="0.01" value={form.purchaseInr} onChange={(e) => setForm({ ...form, purchaseInr: e.target.value })} required />
            <Input label={t.products.sellingPrice} type="number" step="0.01" value={form.sellingInr} onChange={(e) => setForm({ ...form, sellingInr: e.target.value })} required />
            <Input label="MRP ₹" type="number" step="0.01" value={form.mrpInr} onChange={(e) => setForm({ ...form, mrpInr: e.target.value })} />
            <Input label="Wholesale ₹" type="number" step="0.01" value={form.wholesaleInr} onChange={(e) => setForm({ ...form, wholesaleInr: e.target.value })} />
            <Input label="Min Selling ₹" type="number" step="0.01" value={form.minSellingInr} onChange={(e) => setForm({ ...form, minSellingInr: e.target.value })} />
            <Input label={t.products.gstPercent} type="number" step="0.01" value={form.gstPercent} onChange={(e) => setForm({ ...form, gstPercent: e.target.value })} />
            <Input label="Reorder Level" type="number" value={form.reorderLevel} onChange={(e) => setForm({ ...form, reorderLevel: e.target.value })} />
            <div className="md:col-span-2">
              <Input label="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Fresh quality pack..." />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 text-xs text-slate-700">
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.taxInclusive} onChange={(e) => setForm({ ...form, taxInclusive: e.target.checked })} /> Tax Inclusive</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.batchTracking} onChange={(e) => setForm({ ...form, batchTracking: e.target.checked })} /> Batch Tracking</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.expiryTracking} onChange={(e) => setForm({ ...form, expiryTracking: e.target.checked })} /> Expiry Tracking</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.weightTracking} onChange={(e) => setForm({ ...form, weightTracking: e.target.checked })} /> Variable Weight</label>
          </div>

          <details className="rounded-lg border border-slate-200 p-3">
            <summary className="cursor-pointer text-xs font-semibold text-slate-700">More Translations (Hindi, Telugu, Malayalam, Kannada)</summary>
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
              <Input label="Hindi (हिन्दी)" value={form.hindiName} onChange={(e) => setForm({ ...form, hindiName: e.target.value })} />
              <Input label="Telugu (తెలుగు)" value={form.teluguName} onChange={(e) => setForm({ ...form, teluguName: e.target.value })} />
              <Input label="Malayalam (മലയാളം)" value={form.malayalamName} onChange={(e) => setForm({ ...form, malayalamName: e.target.value })} />
              <Input label="Kannada (ಕನ್ನಡ)" value={form.kannadaName} onChange={(e) => setForm({ ...form, kannadaName: e.target.value })} />
            </div>
          </details>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => { setShowCreate(false); setEditing(null); }}>{t.common.cancel}</Button>
            <Button type="submit">{editing ? t.common.save : t.products.addBtn}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(barcodeTarget)} title="Print Barcode Label" onClose={() => setBarcodeTarget(null)} maxWidth="max-w-sm">
        {barcodeTarget && (
          <div className="space-y-4 text-center">
            <div className="rounded-xl border-2 border-dashed border-slate-300 bg-white p-5">
              <div className="text-sm font-bold text-slate-900">{barcodeTarget.name}</div>
              <div className="my-2 font-mono text-2xl font-black tracking-[0.25em] text-slate-900">
                ||| {barcodeTarget.barcode || barcodeTarget.sku} |||
              </div>
              <div className="text-xs text-slate-500">SKU: {barcodeTarget.sku}</div>
              <div className="mt-1 text-base font-bold text-slate-900">MRP ₹{(Number(barcodeTarget.mrp_paise || barcodeTarget.selling_price_paise) / 100).toFixed(2)}</div>
            </div>
            <Button onClick={() => window.print()} className="w-full">Print Label</Button>
          </div>
        )}
      </Modal>

      <Modal open={showImport} title="Bulk CSV Product Import" onClose={() => setShowImport(false)}>
        <div className="space-y-3">
          <p className="text-xs text-slate-600">Columns: <code>SKU,Name,TamilName,Unit,PurchaseINR,SellingINR,GST</code></p>
          <textarea
            rows={7}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            className="w-full rounded-lg border border-slate-300 p-3 font-mono text-xs"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowImport(false)}>{t.common.cancel}</Button>
            <Button onClick={() => void handleBulkImport()}>Import Products</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
