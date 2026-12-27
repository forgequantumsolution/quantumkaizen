// Corrective action requests raised on this supplier.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from 'antd';
import { Plus } from 'lucide-react';
import { useScars, type SupplierDetail } from '../api';
import ScarForm from '../components/ScarForm';
import ScarTable from '../components/ScarTable';
import { Card, Empty, LoadError } from '../components/shared';

export default function ScarsTab({ supplier: s, canRaise }: { supplier: SupplierDetail; canRaise: boolean }) {
  const navigate = useNavigate();
  const { data, isLoading, error, refetch } = useScars({ supplier_id: s.id, page_size: 200 });
  const [raising, setRaising] = useState(false);
  if (error) return <LoadError error={error} onRetry={() => refetch()} what="The corrective action requests" />;
  const raise = canRaise ? <Button size="small" icon={<Plus size={13} />} onClick={() => setRaising(true)}>Raise request</Button> : null;
  return (
    <Card title="Corrective action requests" aside={raise} flush>
      <ScarTable hideSupplier rows={data?.data ?? []} loading={isLoading} pagination={false}
        empty={<Empty title="No corrective action requests" hint="Raise one when a lot is rejected, a complaint is traced to the supplier or an audit finding needs the supplier to act." action={raise} />} />
      {raising && <ScarForm supplier={{ id: s.id, name: s.name }} onClose={() => setRaising(false)} onCreated={(id) => navigate(`/supplier-quality/scars/${id}`)} />}
    </Card>
  );
}
