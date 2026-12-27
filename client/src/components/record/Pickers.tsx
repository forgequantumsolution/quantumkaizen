// Product and batch pickers for quality records. A product or batch held in
// the system is picked from the list and stored by its id; one that is not is
// typed. When the product list cannot be read (the laboratory module is off,
// or the user has no access) only the typed form is offered.
import { useState } from 'react';
import { DatePicker, Input } from 'antd';
import dayjs from 'dayjs';
import { RemoteSelect, fmtDate } from './RecordParts';
import { useLookup } from './recordApi';

export interface ProductValue { id: string | null; name: string; strength?: string | null }
export interface BatchValue { id: string | null; batchNo: string; expiry: string | null; productId?: string | null; productName?: string | null; size?: number | null; unit?: string | null }

interface ProductRow { id: string; code: string; name: string; strength: string | null }
interface BatchRow { id: string; batch_no: string; product_id: string; product_name: string; strength: string | null; exp_date: string; size: number; unit: string }

const SWITCH = 'mt-1 text-[12px] font-medium text-blue-700 hover:underline';

/** `lookupBase` is the module's own look-up address, e.g. "/complaints/lookups". */
export function ProductPicker({ lookupBase, value, onChange, disabled }: { lookupBase: string; value: ProductValue; onChange: (v: ProductValue) => void; disabled?: boolean }) {
  const probe = useLookup<ProductRow>(`${lookupBase}/products`, {}, !disabled);
  const listed = probe.data?.available === true;
  const [typing, setTyping] = useState(!value.id && !!value.name);
  if (!listed || typing) {
    return (
      <div>
        <Input disabled={disabled} value={value.name} maxLength={200} placeholder="Product name" aria-label="Product name" onChange={(e) => onChange({ id: null, name: e.target.value, strength: value.strength })} />
        {listed
          ? <button type="button" className={SWITCH} onClick={() => { setTyping(false); onChange({ id: null, name: '' }); }}>Choose from the product list</button>
          : probe.data && <p className="mt-1 text-[12px] text-gray-500">The product list is not available to you, so type the name.</p>}
      </div>
    );
  }
  return (
    <div>
      <RemoteSelect<ProductRow & { number?: string }>
        url={`${lookupBase}/products`} value={value.id} initialLabel={value.name || null} disabled={disabled} placeholder="Search by product name or code"
        label={(p) => [p.name, p.strength, p.code].filter(Boolean).join(' · ')}
        onChange={(id, p) => onChange(id && p ? { id, name: p.name, strength: p.strength } : { id: null, name: '' })}
      />
      <button type="button" className={SWITCH} onClick={() => { setTyping(true); onChange({ id: null, name: '' }); }}>Product not in the list? Type its name</button>
    </div>
  );
}

export function BatchPicker({ lookupBase, productId, value, onChange, disabled }: { lookupBase: string; /** Narrows the list to one product. */ productId?: string | null; value: BatchValue; onChange: (v: BatchValue) => void; disabled?: boolean }) {
  const probe = useLookup<BatchRow>(`${lookupBase}/batches`, { product_id: productId ?? undefined }, !disabled);
  const listed = probe.data?.available === true;
  const [typing, setTyping] = useState(!value.id && !!value.batchNo);
  const empty: BatchValue = { id: null, batchNo: '', expiry: null };
  if (!listed || typing) {
    return (
      <div>
        <div className="grid grid-cols-2 gap-2">
          <Input disabled={disabled} value={value.batchNo} maxLength={100} placeholder="Batch number" aria-label="Batch number" onChange={(e) => onChange({ ...value, id: null, batchNo: e.target.value })} />
          <DatePicker disabled={disabled} className="w-full" placeholder="Expiry date" aria-label="Expiry date" value={value.expiry ? dayjs(value.expiry) : null} onChange={(d) => onChange({ ...value, id: null, expiry: d ? d.toISOString() : null })} />
        </div>
        {listed && <button type="button" className={SWITCH} onClick={() => { setTyping(false); onChange(empty); }}>Choose from the batch list</button>}
      </div>
    );
  }
  return (
    <div>
      <RemoteSelect<BatchRow & { number?: string }>
        key={productId ?? 'all'} url={`${lookupBase}/batches`} params={{ product_id: productId ?? undefined }} value={value.id} initialLabel={value.batchNo || null} disabled={disabled}
        placeholder={productId ? 'Search by batch number' : 'Search by batch number (any product)'}
        label={(b) => [b.batch_no, productId ? null : b.product_name, `expires ${fmtDate(b.exp_date)}`].filter(Boolean).join(' · ')}
        onChange={(id, b) => onChange(id && b ? { id, batchNo: b.batch_no, expiry: b.exp_date, productId: b.product_id, productName: b.product_name, size: b.size, unit: b.unit } : empty)}
      />
      <button type="button" className={SWITCH} onClick={() => { setTyping(true); onChange(empty); }}>Batch not in the list? Type its number</button>
    </div>
  );
}
