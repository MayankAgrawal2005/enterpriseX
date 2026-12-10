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
}

interface ProductItem {
  id: string;
  sku: string;
  name: string;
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
}

interface DraftAttribute {
  name: string;
  valuesText: string;
}

interface DraftVariant {
  sku: string;
  variantName: string;
  attributeValues: Record<string, string>;
  purchasePrice: string;
  sellingPrice: string;
  reorderLevel: string;
}

export default function ProductsPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSellingRupees, setEditSellingRupees] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [imageDocumentId, setImageDocumentId] = useState<string | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);

  const [form, setForm] = useState({
    name: '',
    sku: '',
    productType: 'SIMPLE' as 'SIMPLE' | 'VARIABLE',
    categoryId: '',
    unitId: '',
    taxRateId: '',
    purchasePrice: '',
    sellingPrice: '',
    reorderLevel: '10',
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
      return {
        sku: `${baseSku}-${suffix}`,
        variantName: vals.join(' / '),
        attributeValues: combo,
        purchasePrice: form.purchasePrice || '0',
        sellingPrice: form.sellingPrice || '0',
        reorderLevel: form.reorderLevel || '5',
      };
    });
    setVariants(generated);
  }

  async function handleImageUpload(file: File) {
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
      fd.append('entityType', 'PRODUCT');
      const res = await fetch('/api/v1/documents/upload', { method: 'POST', body: fd });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Image upload failed.');
      }
      setImageDocumentId(json.data.id);
      setImagePreview(URL.createObjectURL(file));
      toast.success('Product image uploaded.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploadingImg(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSavingProduct(true);
    try {
      const payload: Record<string, unknown> = {
        name: form.name,
        sku: form.sku,
        productType: form.productType,
        categoryId: form.categoryId,
        unitId: form.unitId,
        taxRateId: form.taxRateId,
        purchasePricePaise: rupeesToPaise(form.purchasePrice || '0'),
        sellingPricePaise: rupeesToPaise(form.sellingPrice || '0'),
        reorderLevel: Number(form.reorderLevel || 0),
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
            values: a.valuesText.split(',').map((v) => v.trim()).filter(Boolean),
          }))
          .filter((a) => a.name && a.values.length > 0);
        payload.variants = variants.map((v) => ({
          sku: v.sku,
          variantName: v.variantName,
          attributeValues: v.attributeValues,
          purchasePricePaise: rupeesToPaise(v.purchasePrice || form.purchasePrice || '0'),
          sellingPricePaise: rupeesToPaise(v.sellingPrice || form.sellingPrice || '0'),
          reorderLevel: Number(v.reorderLevel || 0),
        }));
      }

      await apiFetch('/master/products', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await invalidateAll();
      toast.success('Product created successfully.');
      setShowAdd(false);
      setVariants([]);
      setImageDocumentId(null);
      setImagePreview(null);
      setForm({
        name: '',
        sku: '',
        productType: 'SIMPLE',
        categoryId: '',
        unitId: '',
        taxRateId: '',
        purchasePrice: '',
        sellingPrice: '',
        reorderLevel: '10',
      });
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create product.');
    } finally {
      setSavingProduct(false);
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
          <button onClick={() => setShowAdd(!showAdd)} className="ex-btn-primary px-4 py-2 text-sm font-medium">
            Add Product
          </button>
        </div>

        {showAdd && (
          <form onSubmit={handleCreate} className="ex-card p-5 space-y-4">
            <div className="grid sm:grid-cols-3 gap-3">
              <input placeholder="Product Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
              <input placeholder="Base SKU (e.g. SHIRT-BASE)" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
              <select value={form.productType} onChange={(e) => setForm({ ...form, productType: e.target.value as 'SIMPLE' | 'VARIABLE' })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm">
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
                              <button type="button" onClick={() => setVariants(variants.filter((_, idx) => idx !== i))} className="text-[#991B1B]">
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
                {savingProduct ? 'Saving Product...' : 'Save Product'}
              </button>
              <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 text-sm rounded-lg border border-[#E4E0D6]">Cancel</button>
            </div>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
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
                <tr><td colSpan={10} className="p-6 text-center text-[#64748B]">Loading products...</td></tr>
              ) : (data?.items ?? []).length === 0 ? (
                <tr><td colSpan={10} className="p-6 text-center text-[#64748B]">No products available.</td></tr>
              ) : (
                (data?.items ?? []).map((p) => (
                <React.Fragment key={p.id}>
                  <tr>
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
                      <button onClick={() => { setEditingId(p.id); setEditSellingRupees(String(p.sellingPricePaise / 100)); }} className="text-[#24465F] hover:underline">Edit</button>
                      <button onClick={() => handleArchiveToggle(p)} className="text-[#64748B] hover:underline">{p.status === 'ACTIVE' ? 'Archive' : 'Restore'}</button>
                      <button onClick={() => handleDelete(p.id)} className="text-[#991B1B] hover:underline">Delete</button>
                    </td>
                  </tr>
                  {expandedId === p.id && p.variants && (
                    <tr className="bg-[#F7F4EB]/70">
                      <td colSpan={10} className="p-3">
                        <div className="grid sm:grid-cols-3 gap-2 text-xs">
                          {p.variants.map((v) => (
                            <div key={v.id} className="p-2.5 rounded border border-[#E4E0D6] bg-white flex justify-between">
                              <div>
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
