'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { EnterpriseLogo } from '@/components/EnterpriseLogo';
import { apiFetch, ApiClientError } from '@/lib/api';

interface Plan {
  id: string;
  code: string;
  name: string;
  pricePaise: number;
  billingInterval: string;
}

const INDUSTRIES = [
  'Clothing & Apparel',
  'Furniture',
  'Electronics',
  'Computer Accessories',
  'Stationery',
  'Retail',
  'Wholesale & Distribution',
  'Manufacturing',
  'Other',
];

function RegisterCompanyForm() {
  const searchParams = useSearchParams();
  const initialPlanId = searchParams.get('planId') || '';

  const { data: plans } = useQuery({
    queryKey: ['public-plans'],
    queryFn: () => apiFetch<Plan[]>('/public/plans'),
  });

  const [form, setForm] = useState({
    companyName: '',
    legalName: '',
    industry: 'Clothing & Apparel',
    specifyIndustry: '',
    companyEmail: '',
    companyPhone: '',
    website: '',
    gstin: '',
    pan: '',
    description: '',
    addressLine1: '',
    addressLine2: '',
    city: '',
    state: '',
    pinCode: '',
    country: 'India',
    adminFullName: '',
    adminEmail: '',
    adminPhone: '',
    baseCurrency: 'INR',
    timezone: 'Asia/Kolkata',
    financialYearStartMonth: '4',
    selectedPlanId: initialPlanId,
    acceptedTerms: false,
    acceptedPrivacy: false,
  });
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [successData, setSuccessData] = useState<{
    registrationReference: string;
    companyName: string;
  } | null>(null);

  useEffect(() => {
    if (!form.selectedPlanId && plans && plans.length > 0) {
      setForm((prev) => ({ ...prev, selectedPlanId: plans[0].id }));
    }
  }, [plans, form.selectedPlanId]);

  function updateField(key: string, value: string | boolean) {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!form.companyName.trim()) errs.companyName = 'Company Name is required.';
    if (form.industry === 'Other' && !form.specifyIndustry.trim()) {
      errs.specifyIndustry = 'Please specify your industry.';
    }
    if (!form.companyEmail.includes('@')) errs.companyEmail = 'Valid Company Email is required.';
    if (form.companyPhone.trim().length < 7) errs.companyPhone = 'Valid Company Phone is required.';
    if (!form.addressLine1.trim()) errs.addressLine1 = 'Address Line 1 is required.';
    if (!form.city.trim()) errs.city = 'City is required.';
    if (!form.state.trim()) errs.state = 'State is required.';
    if (!form.pinCode.trim()) errs.pinCode = 'PIN Code is required.';
    if (!form.adminFullName.trim()) errs.adminFullName = 'Administrator Full Name is required.';
    if (!form.adminEmail.includes('@')) errs.adminEmail = 'Valid Administrator Email is required.';
    if (form.adminPhone.trim().length < 7) errs.adminPhone = 'Valid Administrator Phone is required.';
    if (!form.selectedPlanId) errs.selectedPlanId = 'Please select a subscription plan.';
    if (!form.acceptedTerms) errs.acceptedTerms = 'You must accept the Terms and Conditions.';
    if (!form.acceptedPrivacy) errs.acceptedPrivacy = 'You must accept the Privacy Policy.';

    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      toast.error('Please correct the highlighted fields.');
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => {
        fd.append(k, String(v));
      });
      if (logoFile) {
        fd.append('logo', logoFile);
      }

      const res = await fetch('/api/v1/public/register-company', {
        method: 'POST',
        body: fd,
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        if (json?.error?.fieldErrors) {
          setFieldErrors(json.error.fieldErrors);
        }
        throw new ApiClientError(
          res.status,
          json?.error?.code || 'VALIDATION_ERROR',
          json?.error?.message || 'Registration failed.'
        );
      }

      setSuccessData({
        registrationReference: json.data.registrationReference,
        companyName: json.data.companyName,
      });
      toast.success('Company registration submitted successfully.');
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Unable to submit registration.';
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  if (successData) {
    return (
      <div className="ex-card p-8 max-w-xl mx-auto text-center space-y-5">
        <div className="h-14 w-14 rounded-full bg-[#E4F1E9] text-[#287D64] flex items-center justify-center mx-auto">
          <CheckCircle2 className="h-8 w-8" />
        </div>
        <h2 className="font-display text-3xl font-bold text-[#202C36]">Registration Submitted</h2>
        <p className="text-sm text-[#64748B]">
          Company registration submitted successfully. Your request is awaiting approval.
        </p>
        <div className="p-4 rounded-xl bg-[#EFEADF] border border-[#E4E0D6] space-y-1">
          <p className="text-xs text-[#64748B]">Registration Reference</p>
          <p className="text-2xl font-bold text-[#24465F] tracking-wide">{successData.registrationReference}</p>
          <p className="text-xs text-[#202C36] font-medium">{successData.companyName}</p>
        </div>
        <p className="text-xs text-[#64748B]">
          Once approved by the Platform Super Administrator, your ERP Administrator will receive an activation link to set their password.
        </p>
        <div className="flex justify-center gap-3 pt-2">
          <Link href="/login" className="ex-btn-primary px-5 py-2.5 text-sm font-semibold">
            Back to Sign In
          </Link>
          <Link href="/" className="px-5 py-2.5 text-sm font-medium border border-[#E4E0D6] rounded-lg bg-white">
            Return Home
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Section A — Company Information */}
      <div className="ex-card p-6 space-y-4">
        <h2 className="text-base font-bold text-[#24465F] border-b border-[#E4E0D6] pb-2">
          Section A — Company Information
        </h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Company Name *</label>
            <input
              type="text"
              value={form.companyName}
              onChange={(e) => updateField('companyName', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            />
            {fieldErrors.companyName && <p className="text-xs text-[#991B1B] mt-1">{fieldErrors.companyName}</p>}
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Legal Name (Optional)</label>
            <input
              type="text"
              value={form.legalName}
              onChange={(e) => updateField('legalName', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Industry *</label>
            <select
              value={form.industry}
              onChange={(e) => updateField('industry', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            >
              {INDUSTRIES.map((ind) => (
                <option key={ind} value={ind}>{ind}</option>
              ))}
            </select>
          </div>
          {form.industry === 'Other' && (
            <div>
              <label className="block text-xs font-medium mb-1">Specify Industry *</label>
              <input
                type="text"
                value={form.specifyIndustry}
                onChange={(e) => updateField('specifyIndustry', e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
              />
              {fieldErrors.specifyIndustry && <p className="text-xs text-[#991B1B] mt-1">{fieldErrors.specifyIndustry}</p>}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium mb-1">Company Email *</label>
            <input
              type="email"
              value={form.companyEmail}
              onChange={(e) => updateField('companyEmail', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            />
            {fieldErrors.companyEmail && <p className="text-xs text-[#991B1B] mt-1">{fieldErrors.companyEmail}</p>}
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Company Phone Number *</label>
            <input
              type="text"
              value={form.companyPhone}
              onChange={(e) => updateField('companyPhone', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            />
            {fieldErrors.companyPhone && <p className="text-xs text-[#991B1B] mt-1">{fieldErrors.companyPhone}</p>}
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Company Website (Optional)</label>
            <input
              type="url"
              placeholder="https://example.com"
              value={form.website}
              onChange={(e) => updateField('website', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">GSTIN (Optional)</label>
            <input
              type="text"
              value={form.gstin}
              onChange={(e) => updateField('gstin', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">PAN (Optional, Synthetic Data)</label>
            <input
              type="text"
              value={form.pan}
              onChange={(e) => updateField('pan', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Company Logo (Optional)</label>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              onChange={(e) => setLogoFile(e.target.files?.[0] || null)}
              className="w-full text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-[#EFEADF] file:text-[#24465F] file:font-medium"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">Company Description (Optional)</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => updateField('description', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            />
          </div>
        </div>
      </div>

      {/* Section B — Company Address */}
      <div className="ex-card p-6 space-y-4">
        <h2 className="text-base font-bold text-[#24465F] border-b border-[#E4E0D6] pb-2">
          Section B — Company Address
        </h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">Address Line 1 *</label>
            <input
              type="text"
              value={form.addressLine1}
              onChange={(e) => updateField('addressLine1', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            />
            {fieldErrors.addressLine1 && <p className="text-xs text-[#991B1B] mt-1">{fieldErrors.addressLine1}</p>}
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">Address Line 2 (Optional)</label>
            <input
              type="text"
              value={form.addressLine2}
              onChange={(e) => updateField('addressLine2', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">City *</label>
            <input
              type="text"
              value={form.city}
              onChange={(e) => updateField('city', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            />
            {fieldErrors.city && <p className="text-xs text-[#991B1B] mt-1">{fieldErrors.city}</p>}
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">State *</label>
            <input
              type="text"
              value={form.state}
              onChange={(e) => updateField('state', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            />
            {fieldErrors.state && <p className="text-xs text-[#991B1B] mt-1">{fieldErrors.state}</p>}
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">PIN Code *</label>
            <input
              type="text"
              value={form.pinCode}
              onChange={(e) => updateField('pinCode', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            />
            {fieldErrors.pinCode && <p className="text-xs text-[#991B1B] mt-1">{fieldErrors.pinCode}</p>}
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Country *</label>
            <input
              type="text"
              value={form.country}
              onChange={(e) => updateField('country', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            />
          </div>
        </div>
      </div>

      {/* Section C — Company Administrator Information */}
      <div className="ex-card p-6 space-y-4">
        <h2 className="text-base font-bold text-[#24465F] border-b border-[#E4E0D6] pb-2">
          Section C — Company Administrator Information
        </h2>
        <p className="text-xs text-[#64748B]">
          After platform approval, an activation link will be sent so the ERP Administrator can set their password securely.
        </p>
        <div className="grid sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Full Name *</label>
            <input
              type="text"
              value={form.adminFullName}
              onChange={(e) => updateField('adminFullName', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            />
            {fieldErrors.adminFullName && <p className="text-xs text-[#991B1B] mt-1">{fieldErrors.adminFullName}</p>}
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Email Address *</label>
            <input
              type="email"
              value={form.adminEmail}
              onChange={(e) => updateField('adminEmail', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            />
            {fieldErrors.adminEmail && <p className="text-xs text-[#991B1B] mt-1">{fieldErrors.adminEmail}</p>}
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Phone Number *</label>
            <input
              type="text"
              value={form.adminPhone}
              onChange={(e) => updateField('adminPhone', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            />
            {fieldErrors.adminPhone && <p className="text-xs text-[#991B1B] mt-1">{fieldErrors.adminPhone}</p>}
          </div>
        </div>
      </div>

      {/* Section D — Business Configuration */}
      <div className="ex-card p-6 space-y-4">
        <h2 className="text-base font-bold text-[#24465F] border-b border-[#E4E0D6] pb-2">
          Section D — Business Configuration
        </h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Base Currency</label>
            <input type="text" readOnly value="INR" className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-[#EFEADF] text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Timezone</label>
            <input
              type="text"
              value={form.timezone}
              onChange={(e) => updateField('timezone', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Financial Year Start</label>
            <select
              value={form.financialYearStartMonth}
              onChange={(e) => updateField('financialYearStartMonth', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            >
              <option value="4">April 1</option>
              <option value="1">January 1</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Selected Subscription Plan *</label>
            <select
              value={form.selectedPlanId}
              onChange={(e) => updateField('selectedPlanId', e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
            >
              <option value="">Select a plan</option>
              {plans?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (₹{(p.pricePaise / 100).toLocaleString('en-IN')})
                </option>
              ))}
            </select>
            {fieldErrors.selectedPlanId && <p className="text-xs text-[#991B1B] mt-1">{fieldErrors.selectedPlanId}</p>}
          </div>
        </div>
      </div>

      {/* Section E — Agreement */}
      <div className="ex-card p-6 space-y-3">
        <h2 className="text-base font-bold text-[#24465F] border-b border-[#E4E0D6] pb-2">
          Section E — Agreement
        </h2>
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={form.acceptedTerms}
            onChange={(e) => updateField('acceptedTerms', e.target.checked)}
          />
          <span>I accept the Terms and Conditions *</span>
        </label>
        {fieldErrors.acceptedTerms && <p className="text-xs text-[#991B1B]">{fieldErrors.acceptedTerms}</p>}
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={form.acceptedPrivacy}
            onChange={(e) => updateField('acceptedPrivacy', e.target.checked)}
          />
          <span>I accept the Privacy Policy *</span>
        </label>
        {fieldErrors.acceptedPrivacy && <p className="text-xs text-[#991B1B]">{fieldErrors.acceptedPrivacy}</p>}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link
          href="/login"
          className="px-5 py-2.5 text-sm font-medium rounded-lg border border-[#E4E0D6] bg-white text-[#24465F] inline-flex items-center gap-2"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Sign In
        </Link>
        <button
          type="submit"
          disabled={submitting}
          className="ex-btn-primary px-6 py-2.5 text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60"
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          {submitting ? 'Submitting registration...' : 'Register Company'}
        </button>
      </div>
    </form>
  );
}

export default function RegisterCompanyPage() {
  return (
    <div className="min-h-screen bg-[#F7F4EB] py-10 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <EnterpriseLogo className="h-9 w-9" />
            <span className="font-bold text-lg text-[#24465F]">EnterpriseX</span>
          </Link>
          <Link href="/login" className="text-xs font-medium text-[#24465F] hover:underline">
            Already registered? Sign In
          </Link>
        </div>
        <div className="space-y-1">
          <h1 className="font-display text-3xl lg:text-4xl font-bold text-[#202C36]">
            Register Your Company
          </h1>
          <p className="text-sm text-[#64748B]">
            Submit your organization details to provision an independent EnterpriseX ERP workspace.
          </p>
        </div>
        <Suspense fallback={<div className="ex-card p-8 text-center text-sm">Loading registration form...</div>}>
          <RegisterCompanyForm />
        </Suspense>
      </div>
    </div>
  );
}
