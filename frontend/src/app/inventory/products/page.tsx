'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ImageIcon, Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { formatINR, PaginatedResult, rupeesToPaise } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface ProductVariantItem {
  id: string;
  sku: string;
  variantName: string;
  attributeValues: Record<string, string>;
  purchasePricePaise?: number;
  sellingPricePaise: number;
  reorderLevel: number;
  availableStock: number;
  status: string;
  imageDocumentId?: string | null;
  barcode?: string | null;
}

interface ProductItem {
  id: string;
  sku: string;
  name: string;
  description?: string | null;
  hsnCode?: string | null;
  imageDocumentId?: string | null;
  trackInventory?: boolean;
  productType?: 'SIMPLE' | 'VARIABLE';
  hasVariants?: boolean;
  category: { id: string; name: string };
  unit: { id: string; symbol: string };
  taxRate: { id: string; name: string; percentage: number };
  purchasePricePaise?: number;
  sellingPricePaise: number;
  reorderLevel: number;
  availableStock: number;
  status: string;
  variants?: ProductVariantItem[];
  attributes?: Array<{ id: string; name: string; values: Array<{ value: string }> }>;
}

interface DraftAttribute {
  name: string;
  valuesText: string;
}

interface DraftVariant {
  id?: string;
  sku: string;
  variantName: string;
  attributeValues: Record<string, string>;
  purchasePrice: string;
  sellingPrice: string;
  reorderLevel: string;
  imageDocumentId?: string | null;
  imagePreview?: string | null;
  status: string;
}

function ProductThumbnail({ documentId, alt }: { documentId?: string | null; alt: string }) {
  const { data } = useQuery({
    queryKey: ['document-signed-url', documentId],
    queryFn: () => apiFetch<{ signedUrl: string }>(`/documents/${documentId}/signed-url`),
    enabled: Boolean(documentId),
    staleTime: 4 * 60 * 1000,
  });

  return documentId && data?.signedUrl
    ? <img src={data.signedUrl} alt={alt} className="h-10 w-10 rounded object-cover border border-[#E4E0D6]" />
    : <div className="h-10 w-10 rounded border border-[#E4E0D6] bg-[#F7F4EB] flex items-center justify-center" aria-label="No product image">
        <ImageIcon className="h-4 w-4 text-[#94A3B8]" />
      </div>;
}

export default function ProductsPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSellingRupees, setEditSellingRupees] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [imageDocumentId, setImageDocumentId] = useState<string | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [previousImageDocumentId, setPreviousImageDocumentId] = useState<string | null>(null);
  const [previousVariantImageIds, setPreviousVariantImageIds] = useState<string[]>([]);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);

  const [form, setForm] = useState({
    name: '',
    sku: '',
    productType: 'SIMPLE' as 'SIMPLE' | 'VARIABLE',
    description: '',
    hsnCode: '',
    categoryId: '',
    unitId: '',
    taxRateId: '',
    purchasePrice: '',
    sellingPrice: '',
    reorderLevel: '10',
    trackInventory: true,
  });

  const [attributes, setAttributes] = useState<DraftAttribute[]>([
    { name: 'Size', valuesText: 'M, L' },
    { name: 'Colour', valuesText: 'White, Blue' },
  ]);
  const [variants, setVariants] = useState<DraftVariant[]>([]);

  const { data, isLoading } = useQuery({
    queryKey: [...QUERY_KEYS.products, search],
    queryFn: () => apiFetch<PaginatedResult<ProductItem>>(`/master/products?search=${encodeURIComponent(search)}`),
  });
  const { data: categories = [] } = useQuery({
    queryKey: QUERY_KEYS.categories,
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/admin/categories'),
  });
  const { data: units = [] } = useQuery({
    queryKey: QUERY_KEYS.units,
    queryFn: () => apiFetch<Array<{ id: string; symbol: string; name: string }>>('/admin/units'),
  });
  const { data: taxRates = [] } = useQuery({
    queryKey: QUERY_KEYS.taxRates,
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/admin/tax-rates'),
  });

  async function invalidateAll() {
    await qc.invalidateQueries({ queryKey: QUERY_KEYS.products });
    await qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
  }

  function resetProductForm() {
    setForm({
      name: '',
      sku: '',
      productType: 'SIMPLE',
      description: '',
      hsnCode: '',
      categoryId: '',
      unitId: '',
      taxRateId: '',
      purchasePrice: '',
      sellingPrice: '',
      reorderLevel: '10',
      trackInventory: true,
    });
    setAttributes([
      { name: 'Size', valuesText: 'M, L' },
      { name: 'Colour', valuesText: 'White, Blue' },
    ]);
    setVariants([]);
    setImageDocumentId(null);
    setImagePreview(null);
    setPreviousImageDocumentId(null);
    setPreviousVariantImageIds([]);
  }

  function generateVariantCombinations() {
    const validAttrs = attributes
      .map((a) => ({
        name: a.name.trim(),
        values: a.valuesText
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean),
      }))
      .filter((a) => a.name && a.values.length > 0);

    if (validAttrs.length === 0) {
      toast.error('Add at least one attribute with comma-separated values.');
      return;
    }

    let combos: Array<Record<string, string>> = [{}];
    for (const attr of validAttrs) {
      const next: Array<Record<string, string>> = [];
      for (const c of combos) {
        for (const val of attr.values) {
          next.push({ ...c, [attr.name]: val });
        }
      }
      combos = next;
    }

    const baseSku = (form.sku || 'PRD').trim().toUpperCase();
    const generated: DraftVariant[] = combos.map((combo) => {
      const vals = Object.values(combo);
      const suffix = vals.map((v) => v.slice(0, 3).toUpperCase()).join('-');
      const current = variants.find((variant) =>
        JSON.stringify(Object.entries(variant.attributeValues).sort(([a], [b]) => a.localeCompare(b))) ===
        JSON.stringify(Object.entries(combo).sort(([a], [b]) => a.localeCompare(b)))
      );
      return {
        ...(current?.id ? { id: current.id } : {}),
        sku: current?.sku ?? `${baseSku}-${suffix}`,
        variantName: current?.variantName ?? vals.join(' / '),
        attributeValues: combo,
        purchasePrice: current?.purchasePrice ?? (form.purchasePrice || '0'),
        sellingPrice: current?.sellingPrice ?? (form.sellingPrice || '0'),
        reorderLevel: current?.reorderLevel ?? (form.reorderLevel || '5'),
        imageDocumentId: current?.imageDocumentId,
        imagePreview: current?.imagePreview,
        status: current?.status ?? 'ACTIVE',
      };
    });
    const generatedKeys = new Set(generated.map((variant) =>
      JSON.stringify(Object.entries(variant.attributeValues).sort(([a], [b]) => a.localeCompare(b)))
    ));
    setVariants([
      ...generated,
      ...variants.filter((variant) => variant.id &&
        !generatedKeys.has(JSON.stringify(Object.entries(variant.attributeValues).sort(([a], [b]) => a.localeCompare(b)))))
    ]);
  }

  async function handleImageUpload(file: File, variantIndex?: number) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      toast.error('Only PNG, JPEG, or WEBP images are allowed.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Product image must be under 5 MB.');
      return;
    }
    setUploadingImg(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('bucket', 'product-images');
      fd.append('entityType', variantIndex === undefined ? 'PRODUCT' : 'PRODUCT_VARIANT');
      if (editingProductId) fd.append('entityId', editingProductId);
      const res = await fetch('/api/v1/documents/upload', { method: 'POST', body: fd });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Image upload failed.');
      }
      const documentId = json.data.document.id as string;
      if (variantIndex !== undefined) {
        setVariants((current) => current.map((variant, index) =>
          index === variantIndex
            ? { ...variant,             imageDocumentId: documentId, imagePreview: URL.createObjectURL(file) }
            : variant
        ));
      } else {
        setImageDocumentId(documentId);
        setImagePreview(URL.createObjectURL(file));
      }
      toast.success('Product image uploaded.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploadingImg(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSavingProduct(true);
    try {
      const oldImageIds = [
        previousImageDocumentId,
        ...previousVariantImageIds,
      ].filter((id): id is string => Boolean(id));
      const nextImageIds = [
        imageDocumentId,
        ...variants.map((variant) => variant.imageDocumentId),
      ].filter((id): id is string => Boolean(id));
      const payload: Record<string, unknown> = {
        name: form.name,
        sku: form.sku,
        ...(editingProductId ? {} : { productType: form.productType }),
        categoryId: form.categoryId,
        unitId: form.unitId,
        taxRateId: form.taxRateId,
        description: form.description || null,
        hsnCode: form.hsnCode || null,
        purchasePricePaise: rupeesToPaise(form.purchasePrice || '0'),
        sellingPricePaise: rupeesToPaise(form.sellingPrice || '0'),
        reorderLevel: Number(form.reorderLevel || 0),
        trackInventory: form.trackInventory,
        imageDocumentId,
      };

      if (form.productType === 'VARIABLE') {
        if (variants.length === 0) {
          toast.error('Generate or add at least one variant for a Variable product.');
          return;
        }
        payload.attributes = attributes
          .map((a) => ({
            name: a.name.trim(),
            values: Array.from(new Set(a.valuesText.split(',').map((v) => v.trim()).filter(Boolean))),
          }))
          .filter((a) => a.name && a.values.length > 0);
        payload.variants = variants.map((v) => ({
          ...(v.id ? { id: v.id } : {}),
          sku: v.sku,
          variantName: v.variantName,
          attributeValues: v.attributeValues,
          purchasePricePaise: rupeesToPaise(v.purchasePrice || form.purchasePrice || '0'),
          sellingPricePaise: rupeesToPaise(v.sellingPrice || form.sellingPrice || '0'),
          reorderLevel: Number(v.reorderLevel || 0),
          imageDocumentId: v.imageDocumentId ?? null,
          status: v.status,
        }));
      }

      await apiFetch(editingProductId ? `/master/products/${editingProductId}` : '/master/products', {
        method: editingProductId ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      const obsoleteImageIds = Array.from(new Set(oldImageIds.filter((id) => !nextImageIds.includes(id))));
      const cleanupResults = await Promise.allSettled(obsoleteImageIds.map((id) =>
        apiFetch(`/documents/${id}`, { method: 'DELETE' })
      ));
      if (cleanupResults.some((result) => result.status === 'rejected')) {
        toast.warning('Product saved, but an old image could not be removed because it may still be in use.');
      }
      await invalidateAll();
      toast.success(editingProductId ? 'Product updated successfully.' : 'Product created successfully.');
      setShowAdd(false);
      setEditingProductId(null);
      resetProductForm();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to save product.');
    } finally {
      setSavingProduct(false);
    }

  }

  async function handleEditProduct(product: ProductItem) {
    setEditingProductId(product.id);
    setForm({
      name: product.name,
      sku: product.sku,
      productType: product.productType ?? 'SIMPLE',
      description: product.description ?? '',
      hsnCode: product.hsnCode ?? '',
      categoryId: product.category.id,
      unitId: product.unit.id,
      taxRateId: product.taxRate.id,
      purchasePrice: String((product.purchasePricePaise ?? 0) / 100),
      sellingPrice: String(product.sellingPricePaise / 100),
      reorderLevel: String(product.reorderLevel),
      trackInventory: product.trackInventory ?? true,
    });
    setAttributes((product.attributes ?? []).map((attribute) => ({
      name: attribute.name,
      valuesText: attribute.values.map((value) => value.value).join(', '),
    })));
    setVariants((product.variants ?? []).map((variant) => ({
      id: variant.id,
      sku: variant.sku,
      variantName: variant.variantName,
      attributeValues: variant.attributeValues,
      purchasePrice: String((variant.purchasePricePaise ?? 0) / 100),
      sellingPrice: String(variant.sellingPricePaise / 100),
      reorderLevel: String(variant.reorderLevel),
      imageDocumentId: variant.imageDocumentId,
      status: variant.status,
    })));
    setImageDocumentId(product.imageDocumentId ?? null);
    setPreviousImageDocumentId(product.imageDocumentId ?? null);
    setPreviousVariantImageIds((product.variants ?? []).flatMap((variant) => variant.imageDocumentId ? [variant.imageDocumentId] : []));
    setImagePreview(null);
    setShowAdd(true);
    try {
      if (product.imageDocumentId) {
        const { signedUrl } = await apiFetch<{ signedUrl: string }>(`/documents/${product.imageDocumentId}/signed-url`);
        setImagePreview(signedUrl);
      }
      const variantPreviews = await Promise.all((product.variants ?? []).map(async (variant) => {
        if (!variant.imageDocumentId) return null;
        const { signedUrl } = await apiFetch<{ signedUrl: string }>(`/documents/${variant.imageDocumentId}/signed-url`);
        return { id: variant.id, signedUrl };
      }));
      setVariants((current) => current.map((variant) => ({
        ...variant,
        imagePreview: variantPreviews.find((preview) => preview?.id === variant.id)?.signedUrl ?? null,
      })));
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to load a product image preview.');
    }
  }

  async function handleUpdatePrice(id: string) {
    try {
      await apiFetch(`/master/products/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ sellingPricePaise: rupeesToPaise(editSellingRupees) }),
      });
      await invalidateAll();
      toast.success('Product selling price updated.');
      setEditingId(null);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Update failed.');
    }
  }

  async function handleArchiveToggle(p: ProductItem) {
    await apiFetch(`/master/products/${p.id}/${p.status === 'ACTIVE' ? 'archive' : 'restore'}`, { method: 'POST' });
    await invalidateAll();
    toast.success(p.status === 'ACTIVE' ? 'Product archived.' : 'Product restored.');
  }

  async function handleDelete(id: string) {
    try {
      await apiFetch(`/master/products/${id}`, { method: 'DELETE' });
      await invalidateAll();
      toast.success('Product deleted.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Cannot delete product.');
    }
  }

  return (
    <AppShell title="Products">
      <div className="space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by SKU or product name..."
            className="px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm w-72"
          />
          <button onClick={() => {
            if (showAdd) {
              setShowAdd(false);
              setEditingProductId(null);
              resetProductForm();
            } else {
              setEditingProductId(null);
              resetProductForm();
              setShowAdd(true);
            }
          }} className="ex-btn-primary px-4 py-2 text-sm font-medium">
            Add Product
          </button>
        </div>

        {showAdd && (
          <form onSubmit={handleSave} className="ex-card p-5 space-y-4">
            <div className="grid sm:grid-cols-3 gap-3">
              <input placeholder="Product Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
              <input placeholder="Base SKU (e.g. SHIRT-BASE)" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
              <select disabled={Boolean(editingProductId)} value={form.productType} onChange={(e) => setForm({ ...form, productType: e.target.value as 'SIMPLE' | 'VARIABLE' })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm disabled:bg-gray-100">
                <option value="SIMPLE">Simple Product</option>
                <option value="VARIABLE">Variable Product (Sizes / Colours / Variants)</option>
              </select>
              <select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
                <option value="">Select Category</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <select value={form.unitId} onChange={(e) => setForm({ ...form, unitId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
                <option value="">Select Unit</option>
                {units.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.symbol})</option>)}
              </select>
              <select value={form.taxRateId} onChange={(e) => setForm({ ...form, taxRateId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
                <option value="">Select Tax Rate</option>
                {taxRates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <input type="number" step="0.01" placeholder="Reference Purchase Price (INR, Optional)" value={form.purchasePrice} onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
              <input type="number" step="0.01" placeholder="Default Selling Price (INR) *" value={form.sellingPrice} onChange={(e) => setForm({ ...form, sellingPrice: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
              <input type="number" placeholder="Reorder Level" value={form.reorderLevel} onChange={(e) => setForm({ ...form, reorderLevel: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
              <input placeholder="HSN Code" value={form.hsnCode} onChange={(e) => setForm({ ...form, hsnCode: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
              <input placeholder="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm sm:col-span-2" />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={form.trackInventory} onChange={(e) => setForm({ ...form, trackInventory: e.target.checked })} />
                Track inventory
              </label>
              <div className="sm:col-span-3 flex flex-wrap items-center gap-3 p-3 rounded-lg bg-[#F7F4EB] border border-[#E4E0D6] text-xs">
                <ImageIcon className="h-4 w-4 text-[#24465F]" />
                <span className="font-medium">Product Image (Private Bucket):</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={uploadingImg}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImageUpload(f);
                  }}
                />
                {uploadingImg && <span className="text-[#24465F] inline-flex items-center gap-1"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Uploading Image...</span>}
                {imagePreview && (
                  <div className="flex items-center gap-2">
                    <img src={imagePreview} alt="Preview" className="h-10 w-10 rounded object-cover border border-[#E4E0D6]" />
                    <button type="button" onClick={() => { setImageDocumentId(null); setImagePreview(null); }} className="text-[#991B1B] underline">Remove</button>
                  </div>
                )}
                {imageDocumentId && !imagePreview && (
                  <button type="button" onClick={() => setImageDocumentId(null)} className="text-[#991B1B] underline">Remove current image</button>
                )}
              </div>
            </div>

            {form.productType === 'VARIABLE' && (
              <div className="p-4 rounded-lg bg-[#F7F4EB] border border-[#E4E0D6] space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#24465F]">Product Attributes & Variants</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setAttributes([...attributes, { name: '', valuesText: '' }])}
                      className="px-2.5 py-1 rounded border border-[#E4E0D6] bg-white inline-flex items-center gap-1"
                    >
                      <Plus className="h-3 w-3" /> Add Attribute
                    </button>
                    <button
                      type="button"
                      onClick={generateVariantCombinations}
                      className="px-3 py-1 rounded bg-[#24465F] text-white font-semibold"
                    >
                      Generate Variants
                    </button>
                  </div>
                </div>

                {attributes.map((attr, idx) => (
                  <div key={idx} className="grid sm:grid-cols-5 gap-2 items-center">
                    <input
                      placeholder="Attribute (e.g. Size)"
                      value={attr.name}
                      onChange={(e) => {
                        const next = [...attributes];
                        next[idx].name = e.target.value;
                        setAttributes(next);
                      }}
                      className="px-2.5 py-1.5 rounded border border-[#E4E0D6] bg-white sm:col-span-2"
                    />
                    <input
                      placeholder="Values comma-separated (e.g. S, M, L)"
                      value={attr.valuesText}
                      onChange={(e) => {
                        const next = [...attributes];
                        next[idx].valuesText = e.target.value;
                        setAttributes(next);
                      }}
                      className="px-2.5 py-1.5 rounded border border-[#E4E0D6] bg-white sm:col-span-2"
                    />
                    <button
                      type="button"
                      onClick={() => setAttributes(attributes.filter((_, i) => i !== idx))}
                      className="text-[#991B1B] inline-flex items-center gap-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </button>
                  </div>
                ))}

                {variants.length > 0 && (
                  <div className="overflow-x-auto pt-2">
                    <table className="w-full text-xs bg-white rounded-lg border border-[#E4E0D6]">
                      <thead className="bg-[#EFEADF]">
                        <tr>
                          <th className="p-2 text-left">Variant SKU</th>
                          <th className="p-2 text-left">Variant Name</th>
                          <th className="p-2 text-left">Purchase (INR)</th>
                          <th className="p-2 text-left">Selling (INR)</th>
                          <th className="p-2 text-left">Reorder</th>
                          <th className="p-2 text-left">Variant Image</th>
                          <th className="p-2 text-left">Status</th>
                          <th className="p-2"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {variants.map((v, i) => (
                          <tr key={i} className="border-t border-[#E4E0D6]">
                            <td className="p-1.5">
                              <input value={v.sku} onChange={(e) => { const n = [...variants]; n[i].sku = e.target.value; setVariants(n); }} className="w-full px-2 py-1 border rounded" required />
                            </td>
                            <td className="p-1.5">
                              <input value={v.variantName} onChange={(e) => { const n = [...variants]; n[i].variantName = e.target.value; setVariants(n); }} className="w-full px-2 py-1 border rounded" required />
                            </td>
                            <td className="p-1.5">
                              <input type="number" step="0.01" value={v.purchasePrice} onChange={(e) => { const n = [...variants]; n[i].purchasePrice = e.target.value; setVariants(n); }} className="w-24 px-2 py-1 border rounded" required />
                            </td>
                            <td className="p-1.5">
                              <input type="number" step="0.01" value={v.sellingPrice} onChange={(e) => { const n = [...variants]; n[i].sellingPrice = e.target.value; setVariants(n); }} className="w-24 px-2 py-1 border rounded" required />
                            </td>
                            <td className="p-1.5">
                              <input type="number" value={v.reorderLevel} onChange={(e) => { const n = [...variants]; n[i].reorderLevel = e.target.value; setVariants(n); }} className="w-16 px-2 py-1 border rounded" required />
                            </td>
                            <td className="p-1.5">
                              <input type="file" accept="image/png,image/jpeg,image/webp" disabled={uploadingImg} onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) handleImageUpload(file, i);
                              }} className="max-w-32" />
                              {v.imagePreview && <img src={v.imagePreview} alt="" className="mt-1 h-8 w-8 rounded object-cover" />}
                              {v.imageDocumentId && <button type="button" onClick={() => setVariants((current) => current.map((item, index) =>
                                index === i ? { ...item, imageDocumentId: null, imagePreview: null } : item
                              ))} className="block text-[#991B1B] underline">Remove</button>}
                            </td>
                            <td className="p-1.5">
                              <select value={v.status} onChange={(e) => { const n = [...variants]; n[i].status = e.target.value; setVariants(n); }} className="px-2 py-1 border rounded">
                                <option value="ACTIVE">Active</option>
                                <option value="ARCHIVED">Archived</option>
                              </select>
                            </td>
                            <td className="p-1.5">
                              <button type="button" disabled={Boolean(v.id)} onClick={() => setVariants(variants.filter((_, idx) => idx !== i))} className="text-[#991B1B] disabled:text-gray-400">
                                Remove
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            <div className="flex gap-2">
              <button type="submit" disabled={savingProduct || uploadingImg} className="ex-btn-emerald px-4 py-2 text-sm font-medium inline-flex items-center gap-1.5">
                {savingProduct && <Loader2 className="h-4 w-4 animate-spin" />}
                {savingProduct ? editingProductId ? 'Updating Product...' : 'Saving Product...' : editingProductId ? 'Update Product' : 'Save Product'}
              </button>
              <button type="button" onClick={() => { setShowAdd(false); setEditingProductId(null); resetProductForm(); }} className="px-4 py-2 text-sm rounded-lg border border-[#E4E0D6]">Cancel</button>
            </div>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="p-3">Image</th>
                <th className="p-3">SKU</th>
                <th className="p-3">Product Name</th>
                <th className="p-3">Type</th>
                <th className="p-3">Category</th>
                <th className="p-3">Unit</th>
                <th className="p-3">Reference Purchase</th>
                <th className="p-3">Selling Price</th>
                <th className="p-3">Available Stock</th>
                <th className="p-3">Status</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={11} className="p-6 text-center text-[#64748B]">Loading products...</td></tr>
              ) : (data?.items ?? []).length === 0 ? (
                <tr><td colSpan={11} className="p-6 text-center text-[#64748B]">No products available.</td></tr>
              ) : (
                (data?.items ?? []).map((p) => (
                <React.Fragment key={p.id}>
                  <tr>
                    <td className="p-3"><ProductThumbnail documentId={p.imageDocumentId} alt={p.name} /></td>
                    <td className="p-3 font-medium">{p.sku}</td>
                    <td className="p-3">
                      <div className="font-medium">{p.name}</div>
                      {p.hasVariants && p.variants && (
                        <button
                          onClick={() => setExpandedId(expandedId === p.id ? null : p.id)}
                          className="text-[11px] text-[#287D64] hover:underline"
                        >
                          {expandedId === p.id ? 'Hide' : 'View'} {p.variants.length} variants
                        </button>
                      )}
                    </td>
                    <td className="p-3 text-xs">{p.productType || 'SIMPLE'}</td>
                    <td className="p-3">{p.category.name}</td>
                    <td className="p-3">{p.unit.symbol}</td>
                    <td className="p-3">{p.purchasePricePaise !== undefined ? formatINR(p.purchasePricePaise) : '-'}</td>
                    <td className="p-3">
                      {editingId === p.id ? (
                        <div className="flex gap-1">
                          <input value={editSellingRupees} onChange={(e) => setEditSellingRupees(e.target.value)} className="w-20 px-2 py-1 border rounded text-xs" />
                          <button onClick={() => handleUpdatePrice(p.id)} className="text-xs text-[#287D64] font-semibold">Save</button>
                        </div>
                      ) : (
                        formatINR(p.sellingPricePaise)
                      )}
                    </td>
                    <td className="p-3 font-medium">{p.availableStock} {p.unit.symbol}</td>
                    <td className="p-3"><StatusPill status={p.status} /></td>
                    <td className="p-3 space-x-2 text-xs">
                      <button onClick={() => handleEditProduct(p)} className="text-[#24465F] hover:underline">Edit</button>
                      <button onClick={() => { setEditingId(p.id); setEditSellingRupees(String(p.sellingPricePaise / 100)); }} className="text-[#24465F] hover:underline">Price</button>
                      <button onClick={() => handleArchiveToggle(p)} className="text-[#64748B] hover:underline">{p.status === 'ACTIVE' ? 'Archive' : 'Restore'}</button>
                      <button onClick={() => handleDelete(p.id)} className="text-[#991B1B] hover:underline">Delete</button>
                    </td>
                  </tr>
                  {expandedId === p.id && p.variants && (
                    <tr className="bg-[#F7F4EB]/70">
                      <td colSpan={11} className="p-3">
                        <div className="grid sm:grid-cols-3 gap-2 text-xs">
                          {p.variants.map((v) => (
                            <div key={v.id} className="p-2.5 rounded border border-[#E4E0D6] bg-white flex justify-between">
                              <div>
                                <ProductThumbnail documentId={v.imageDocumentId} alt={v.variantName} />
                                <div className="font-semibold text-[#24465F]">{v.sku}</div>
                                <div className="text-[#64748B]">{v.variantName}</div>
                              </div>
                              <div className="text-right">
                                <div>{formatINR(v.sellingPricePaise)}</div>
                                <div className="text-[#287D64] font-medium">Avail: {v.availableStock}</div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              )))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
