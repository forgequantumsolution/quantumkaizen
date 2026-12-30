import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';

export interface Organization {
  id: string;
  name: string;
  tenantCode: string;
  industry: string;
  website: string | null;
  address: string | null;
  standards: string[];
  timezone: string;
  dateFormat: string;
  logoUrl: string | null;
  reportFooterText: string | null;
  /** Letterhead details printed on the Certificate of Analysis. */
  licenceNo: string | null;
  phone: string | null;
  email: string | null;
  createdAt: string;
  updatedAt: string;
}

export type UpdateOrganizationInput = Partial<
  Omit<Organization, 'id' | 'createdAt' | 'updatedAt'>
>;

export function useOrganization() {
  return useQuery({
    queryKey: ['organization'],
    queryFn: async () => {
      const { data } = await api.get('/organization');
      return data as Organization;
    },
  });
}

export function useIndustries() {
  return useQuery({
    queryKey: ['organization', 'industries'],
    queryFn: async () => {
      const { data } = await api.get('/organization/industries');
      return Array.isArray(data) ? (data as string[]) : [];
    },
    staleTime: 60 * 60_000,
  });
}

export function useUpdateOrganization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: UpdateOrganizationInput) => {
      const { data } = await api.put('/organization', body);
      return data as Organization;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['organization'] }),
  });
}

export const SUGGESTED_STANDARDS_BY_INDUSTRY: Record<string, string[]> = {
  Pharmaceuticals: ['Schedule M', 'WHO-GMP', '21 CFR Part 11', '21 CFR 210/211', 'EU GMP', 'ICH Q9', 'ICH Q10'],
  'API / Bulk Drugs': ['Schedule M', 'ICH Q7', 'WHO-GMP', '21 CFR Part 11', 'ICH Q9', 'ICH Q10'],
  'Biotechnology & Vaccines': ['Schedule M', 'WHO-GMP', 'ICH Q5', '21 CFR Part 11', 'EU GMP Annex 1', 'ICH Q10'],
  'Contract Manufacturing (CDMO)': ['Schedule M', 'WHO-GMP', 'EU GMP', '21 CFR Part 11', 'ICH Q10'],
  'Contract Testing Laboratory': ['Schedule L-I', 'ISO/IEC 17025', 'NABL', '21 CFR Part 11'],
  'Medical Devices': ['Medical Devices Rules 2017', 'ISO 13485', 'ISO 14971', '21 CFR Part 820'],
  'AYUSH / Herbal': ['Schedule T', 'WHO-GMP', 'ISO 9001'],
  Nutraceuticals: ['FSSAI', 'ISO 22000', 'HACCP'],
  Other: [],
};
