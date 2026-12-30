// "Connected records" as a tab. Returns nothing when the module is off or the
// person may not open the record's connections, so no empty tab is shown.
import type { TabsProps } from 'antd';
import { useConnections } from '@/lib/api/records';
import ConnectedRecords from './ConnectedRecords';
import { apiStatus } from './recordApi';

export function useConnectedTab(type: string, id: string | undefined): NonNullable<TabsProps['items']> {
  const { data, error } = useConnections(type, id);
  if (!id || apiStatus(error) === 403 || apiStatus(error) === 404) return [];
  const n = data?.data.length;
  return [{ key: 'connected', label: `Connected records${n ? ` (${n})` : ''}`, children: <ConnectedRecords type={type} id={id} /> }];
}
