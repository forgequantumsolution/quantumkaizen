import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

/** page → filter name → value. A page that was never touched has no entry. */
export type PageFiltersState = Record<string, Record<string, unknown>>;

const slice = createSlice({
  name: 'pageFilters',
  initialState: {} as PageFiltersState,
  reducers: {
    setPageFilter(state, { payload }: PayloadAction<{ page: string; name: string; value: unknown }>) {
      (state[payload.page] ??= {})[payload.name] = payload.value;
    },
    /** Every filter of one page at once; a filter that is not named returns to its default. */
    replacePageFilters(state, { payload }: PayloadAction<{ page: string; values: Record<string, unknown> }>) {
      state[payload.page] = payload.values;
    },
    /** On sign-out, so the next person on this computer does not see the last one's searches. */
    clearAllPageFilters: () => ({}),
  },
});

export const { setPageFilter, replacePageFilters, clearAllPageFilters } = slice.actions;
export default slice.reducer;
