import { Navigate, Outlet } from 'react-router-dom';
import { LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function ProtectedRoute() {
  const { session, user, isAdmin, loading, adminCheckError, signOut, recheckAdmin } =
    useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F6F7F8] flex items-center justify-center p-6">
        <div className="text-sm text-[#5C646E]">Verifying admin session...</div>
      </div>
    );
  }

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-[#F6F7F8] flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-[#E2E5E9] p-8">
          <div className="flex items-center gap-2 text-red-800 mb-3">
            <ShieldAlert className="w-5 h-5 shrink-0" />
            <span className="text-xs font-medium">Authorization Required</span>
          </div>
          <h1 className="font-display text-2xl font-medium text-[#14171A] mb-2">
            Access Denied — Admin account required
          </h1>
          <p className="text-sm text-[#5C646E] leading-relaxed mb-4">
            You are signed in as{' '}
            <span className="font-medium text-[#14171A]">{user?.email}</span>,
            but this account is not listed in the{' '}
            <code className="font-mono text-xs bg-[#F0F2F4] px-1 py-0.5">
              admins
            </code>{' '}
            table.
          </p>
          {adminCheckError && (
            <p className="text-xs text-red-800 bg-red-50 border border-red-200 p-3 mb-5">
              {adminCheckError}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#14171A] hover:bg-[#252B31] transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
            <button
              type="button"
              onClick={() => void recheckAdmin()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-[#14171A] bg-white border border-[#E2E5E9] hover:bg-[#F0F2F4] transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Recheck Access</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <Outlet />;
}
