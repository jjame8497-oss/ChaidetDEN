import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { session, isAdmin, loading, signIn } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  if (!loading && session && isAdmin) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Enter both your email address and password.');
      return;
    }

    setSubmitting(true);
    const { error: signInError } = await signIn(email, password);
    setSubmitting(false);

    if (signInError) {
      setError(signInError);
      return;
    }

    navigate('/', { replace: true });
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-2 bg-white">
      {/* Editorial photography panel */}
      <div className="hidden lg:flex relative overflow-hidden bg-[#14171A] items-end p-12">
        {!imgFailed ? (
          <img
            src="/src/assets/images/cafe_login_pour_over_1797928199261.jpg"
            alt="Iced espresso and coffee pour-over glass on dark slate counter at Le Verre Inachevé"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div
            className="absolute inset-0 bg-gradient-to-br from-[#14171A] via-[#1B2624] to-[#0D1012]"
            aria-hidden="true"
          />
        )}
        <div
          className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-black/15"
          aria-hidden="true"
        />
        <div className="relative z-10 max-w-md text-white">
          <p className="text-xs font-medium tracking-wide text-white/80 mb-3">
            Cafe &amp; Order Management
          </p>
          <h2 className="font-display text-4xl font-medium tracking-tight leading-tight text-balance mb-3">
            Le Verre Inachevé
          </h2>
          <p className="text-sm leading-relaxed text-white/80">
            Track real-time drink inventory, fulfill Telegram orders, and keep
            every cup accounted for in one calm workspace.
          </p>
        </div>
      </div>

      {/* Sign-in form */}
      <div className="flex flex-col justify-center px-6 py-12 sm:px-12 lg:px-16">
        <div className="w-full max-w-sm mx-auto">
          <div className="lg:hidden mb-8">
            <p className="font-display text-2xl font-medium text-[#14171A]">
              Le Verre Inachevé
            </p>
            <p className="text-xs text-[#5C646E] mt-1">
              Cafe &amp; Order Management
            </p>
          </div>

          <h1 className="font-display text-3xl font-medium tracking-tight text-[#14171A] mb-2">
            Admin sign in
          </h1>
          <p className="text-sm text-[#5C646E] mb-8">
            Sign in with your authorized administrator credentials to manage
            orders and stock.
          </p>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5" noValidate>
            <div>
              <label
                htmlFor="login-email"
                className="block text-xs font-medium text-[#14171A] mb-1.5"
              >
                Email address
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@example.com"
                className="w-full h-11 px-3.5 text-sm text-[#14171A] bg-white border border-[#CFD5DC] focus:border-[#1B4D3E] focus:outline-none transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-medium text-[#14171A] mb-1.5"
              >
                Password
              </label>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full h-11 px-3.5 text-sm text-[#14171A] bg-white border border-[#CFD5DC] focus:border-[#1B4D3E] focus:outline-none transition-colors"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="text-xs leading-relaxed text-red-800 bg-red-50 border border-red-200 px-3.5 py-2.5"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 px-4 text-sm font-medium text-white bg-[#1B4D3E] hover:bg-[#143C30] transition-colors cursor-pointer disabled:opacity-60"
            >
              {submitting ? 'Signing in...' : 'Sign In'}
            </button>
          </form>

          <p className="text-xs text-[#5C646E] mt-8 leading-relaxed">
            Administrator accounts are provisioned directly in Supabase Auth and
            authorized through the database.
          </p>
        </div>
      </div>
    </div>
  );
}
