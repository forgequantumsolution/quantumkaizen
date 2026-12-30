// The Redux store. It holds what a person has set on the list pages (search text,
// filters, tabs), so a list is as they left it when they come back to it.
import { configureStore } from '@reduxjs/toolkit';
import { useAuthStore } from '@/stores/authStore';
import pageFilters, { clearAllPageFilters } from './pageFiltersSlice';

export const store = configureStore({ reducer: { pageFilters } });

// Signing out, being signed out, or signing in as someone else: nobody sees what the last person searched for.
useAuthStore.subscribe((now, before) => {
  if (before.user && now.user?.id !== before.user.id) store.dispatch(clearAllPageFilters());
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
