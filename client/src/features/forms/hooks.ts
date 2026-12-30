import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import type {
  FieldType,
  FormDetailResponse,
  FormDraftResponse,
  FormKind,
  FormListItem,
  FormSectionDef,
  FormType,
  SubmissionListItem,
} from './types';

// Backend wraps GETs in { status, data: <payload> }. Unwrap once here.
const unwrap = async <T>(url: string, params?: Record<string, unknown>): Promise<T> => {
  const r = await api.get(url, { params });
  return (r.data?.data ?? r.data) as T;
};

// ─── Forms ────────────────────────────────────────────
export function useForms(params?: {
  search?: string;
  page_number?: number;
  page_size?: number;
  is_completed?: 'true' | 'false';
  form_type_id?: string;
  kind?: FormKind;
  // Opt into all historical version rows. Default list returns one row
  // per templateKey (latest version); the workflow builder needs to look
  // up old versions still pinned to existing bindings.
  include_all_versions?: 'true' | 'false';
}) {
  return useQuery({
    queryKey: ['forms', params],
    queryFn: () =>
      unwrap<{ forms: FormListItem[]; obj_count: number; max_rows: number }>(
        '/forms/form/get/',
        params
      ),
  });
}

export function useFormDetail(id: string | undefined) {
  return useQuery({
    queryKey: ['form', id],
    queryFn: () => unwrap<FormDetailResponse>(`/forms/form/fields/get/${id}/`),
    enabled: !!id,
  });
}

export function useCreateForm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      title: string;
      description?: string;
      type_id?: string | null;
      kind?: FormKind;
    }) => {
      const r = await api.post('/forms/form/create/', input);
      return r.data?.data as {
        form_id: string;
        id: string;
        version_id: string;
        kind?: FormKind;
      };
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['forms'] }),
  });
}

/** Builder only. Everyone else reads the published form with `useFormDetail`. */
export function useFormDraft(id: string) {
  return useQuery({
    queryKey: ['form-draft', id],
    queryFn: () => unwrap<FormDraftResponse>(`/forms/form_draft/get/${id}/`),
    // Always load afresh: an old copy would be refused when saved.
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export interface FormContent {
  title: string;
  description: string | null;
  formTypeId: string | null;
  sections: FormSectionDef[];
}

export interface PublishFormResult {
  form_id: string;
  version: number;
  version_id: string;
  version_bumped: boolean;
  still_on_old_version: {
    workflows: Array<{ id: string; name: string }>;
    audit_masters: Array<{ id: string; name: string }>;
  } | null;
}

const details = (c: FormContent) => ({
  title: c.title,
  description: c.description,
  form_type: c.formTypeId,
});

export function usePublishForm(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      content: FormContent;
      reason: string;
      baseUpdatedAt: string | null;
    }): Promise<PublishFormResult> => {
      const r = await api.post(`/forms/form/fields/create/${id}/`, {
        sections: input.content.sections,
        form_details: details(input.content),
        change_reason: input.reason || null,
        base_updated_at: input.baseUpdatedAt,
      });
      return r.data?.data as PublishFormResult;
    },
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ['forms'] });
      qc.invalidateQueries({ queryKey: ['form', id] });
      if (result.version_bumped) qc.invalidateQueries({ queryKey: ['form', result.form_id] });
    },
  });
}

export function useSaveDraft(id: string) {
  return useMutation({
    mutationFn: async (input: {
      content: FormContent;
      baseUpdatedAt: string | null;
    }): Promise<{ draft_updated_at: string }> => {
      const r = await api.post(`/forms/form_draft/save/${id}/`, {
        draft_data: { sections: input.content.sections },
        form_details: details(input.content),
        base_updated_at: input.baseUpdatedAt,
      });
      return r.data?.data as { draft_updated_at: string };
    },
  });
}

export function useDiscardDraft(id: string) {
  return useMutation({
    mutationFn: async () => {
      await api.delete(`/forms/form_draft/delete/${id}/`);
    },
  });
}

export function useDeleteForm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/forms/form/delete/${id}/`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['forms'] }),
  });
}

// ─── Field types & form types ───────────────────────
export function useFieldTypes() {
  return useQuery({
    queryKey: ['field-types'],
    queryFn: async () => {
      const r = await api.get('/forms/field_types/');
      return (r.data?.data?.field_types ?? []) as FieldType[];
    },
  });
}

export function useFormTypes() {
  return useQuery({
    queryKey: ['form-types'],
    queryFn: async () => {
      const r = await api.get('/forms/form_types/');
      return (r.data?.data?.data ?? []) as FormType[];
    },
  });
}

export function useCreateFieldType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      label: string;
      description?: string;
      data_type?: string;
    }) => {
      const r = await api.post('/forms/field_types/create/', input);
      return r.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['field-types'] }),
  });
}

export function useDeleteFieldType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/forms/field_types/delete/${id}/`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['field-types'] }),
  });
}

export function useCreateFormType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { name: string }) => {
      const r = await api.post('/forms/form_types/create/', input);
      // Backend envelope: { status, message, data: { id, name, version_id } }
      return (r.data?.data ?? r.data) as {
        id: string;
        name: string;
        version_id?: string;
      };
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['form-types'] }),
  });
}

// ─── Submissions ────────────────────────────────────
export function useSubmission(id: string | undefined) {
  return useQuery({
    queryKey: ['form-submission', id],
    queryFn: async () => {
      const r = await api.get(`/form-submissions/${id}`);
      return (r.data?.data ?? r.data) as SubmissionListItem & {
        responses: Record<string, Record<string, unknown>>;
      };
    },
    enabled: !!id,
  });
}

export function useSubmissions(params?: {
  form_id?: string;
  status?: string;
  ticket_id?: string;
  page_size?: number;
}) {
  return useQuery({
    queryKey: ['form-submissions', params],
    queryFn: async () => {
      const r = await api.get('/form-submissions', { params });
      return (r.data?.data ?? r.data) as {
        items: SubmissionListItem[];
        total: number;
      };
    },
    enabled: params?.ticket_id !== '' && params?.form_id !== '',
  });
}

export function useSubmitForm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      formId: string;
      responses: Record<string, unknown>;
      status?: 'IN_PROGRESS' | 'SUBMITTED';
      meta?: Record<string, unknown>;
    }) => {
      const r = await api.post(`/form-submissions/form/${input.formId}`, {
        responses: input.responses,
        status: input.status ?? 'SUBMITTED',
        meta: input.meta,
      });
      return r.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['form-submissions'] }),
  });
}
