import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Link, Route, Routes } from 'react-router';
import { HealthPage } from './features/health/health-page.js';
import { WorkspaceLayout } from './components/workspace-layout.js';
import { AuthProvider } from './features/auth/auth-provider.js';
import { LoginPage } from './features/auth/login-page.js';
import { ProtectedRoute } from './features/auth/protected-route.js';
import { WorkspacePage } from './features/auth/workspace-page.js';
import { UsersPage } from './features/users/users-page.js';
import { PurchaseOrderEditorPage } from './features/purchase-orders/purchase-order-editor-page.js';
import { ToastProvider } from './components/toast.js';

const queryClient = new QueryClient();

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ToastProvider>
          <AuthProvider>
            <Routes>
              <Route element={<WorkspaceLayout />}>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/system-health" element={<HealthPage />} />
                <Route element={<ProtectedRoute />}>
                  <Route path="/" element={<WorkspacePage />} />
                  <Route path="/purchase-orders/:id" element={<PurchaseOrderEditorPage />} />
                </Route>
                <Route element={<ProtectedRoute admin />}>
                  <Route path="/users" element={<UsersPage />} />
                </Route>
                <Route
                  path="*"
                  element={
                    <main>
                      <h1>Page not found</h1>
                      <Link to="/">Return to workspace</Link>
                    </main>
                  }
                />
              </Route>
            </Routes>
          </AuthProvider>
        </ToastProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
