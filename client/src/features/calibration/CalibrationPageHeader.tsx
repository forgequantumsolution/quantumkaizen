import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import PageToolbar from '@/components/layout/PageToolbar';

/** Header of every Calibration page: the controls sit in the module header's line (see PageToolbar). */
export default function CalibrationPageHeader({ title, icon, actions }: { title: string; icon: LucideIcon; actions?: ReactNode }) {
  return <PageToolbar icon={icon} title={title}>{actions}</PageToolbar>;
}
