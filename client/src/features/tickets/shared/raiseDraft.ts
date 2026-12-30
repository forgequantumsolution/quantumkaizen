/** An unsent ticket, kept in this browser per person and module for a week. */
export interface RaiseDraft {
  workflowId?: string;
  title: string;
  description?: string;
  priorityId?: string;
  severityId?: string;
  departmentId?: string;
  siteId?: string;
  assigneeId?: string;
  classification?: string;
  dueDate?: string;
}

const KEY = 'kaizen:raise-draft:';
const KEEP_MS = 7 * 86_400_000;

export const saveDraft = (key: string, draft: RaiseDraft) => {
  try { localStorage.setItem(KEY + key, JSON.stringify({ at: Date.now(), draft })); } catch { /* storage full or blocked: nothing is lost but the draft */ }
};

export const loadDraft = (key: string): RaiseDraft | null => {
  try {
    const { at, draft } = JSON.parse(localStorage.getItem(KEY + key) ?? 'null') ?? {};
    if (!draft || typeof draft.title !== 'string') return null;
    if (Date.now() - at > KEEP_MS) { clearDraft(key); return null; }
    return draft as RaiseDraft;
  } catch { return null; }
};

export const clearDraft = (key: string) => {
  try { localStorage.removeItem(KEY + key); } catch { /* storage blocked */ }
};
