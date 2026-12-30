import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'react-hot-toast';
import { ConfigProvider, App as AntApp } from 'antd';
import { ToastProvider } from '@/components/shared/Toast';
import { antdTheme } from '@/lib/antdTheme';
import { ErrorBoundary } from '@/components/shared/ErrorBoundary';
import { installGlobalErrorReporting } from '@/lib/errorReporting';
import { Provider } from 'react-redux';
import { store } from '@/store';
import App from './App';
import './index.css';

// Uncaught errors and unhandled promise rejections are reported to the API.
installGlobalErrorReporting();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    if (import.meta.env.PROD) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    } else {
      // Dev: unregister any SW left over from a previous prod build / earlier
      // session. The SW intercepts Vite's /src/* and /@vite/* module requests
      // and serves cached index.html on any miss, breaking HMR with a MIME
      // type error.
      navigator.serviceWorker.getRegistrations().then((regs) => {
        regs.forEach((r) => r.unregister());
      });
    }
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ConfigProvider theme={antdTheme}>
      <AntApp>
        <ErrorBoundary>
        <Provider store={store}>
        <QueryClientProvider client={queryClient}>
          <BrowserRouter>
            <ToastProvider>
              <App />
              <Toaster
                position="top-right"
                toastOptions={{
                  duration: 4000,
                  style: {
                    fontFamily: 'Outfit, system-ui, sans-serif',
                    fontSize: '14px',
                  },
                }}
              />
            </ToastProvider>
          </BrowserRouter>
        </QueryClientProvider>
        </Provider>
        </ErrorBoundary>
      </AntApp>
    </ConfigProvider>
  </React.StrictMode>
);
