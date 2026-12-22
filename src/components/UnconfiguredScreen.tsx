import { supabaseAnonKey, supabaseUrl } from '../lib/supabase';

export function UnconfiguredScreen() {
  const missingUrl = !supabaseUrl;
  const missingAnon = !supabaseAnonKey;

  return (
    <div className="min-h-screen bg-[#F6F7F8] flex items-center justify-center p-6">
      <div className="w-full max-w-xl bg-white border border-[#E2E5E9] p-8">
        <p className="text-xs font-medium text-[#5C646E] mb-2">
          Configuration Required
        </p>
        <h1 className="font-display text-3xl font-medium tracking-tight text-[#14171A] mb-3">
          Supabase is not configured
        </h1>
        <p className="text-sm leading-relaxed text-[#5C646E] mb-6">
          Le Verre Inachevé connects directly to your Supabase project for
          authentication, database records, and Telegram bot Edge Functions. Add
          the missing environment variables to your local{' '}
          <code className="font-mono text-xs bg-[#F0F2F4] px-1.5 py-0.5 text-[#14171A]">
            .env
          </code>{' '}
          file and restart the dev server.
        </p>

        <div className="border border-[#E2E5E9] divide-y divide-[#E2E5E9] mb-6">
          <div className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
            <code className="font-mono text-xs text-[#14171A]">
              VITE_SUPABASE_URL
            </code>
            <span
              className={`text-xs font-medium ${
                missingUrl ? 'text-red-800' : 'text-emerald-800'
              }`}
            >
              {missingUrl ? 'Missing' : 'Set'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
            <code className="font-mono text-xs text-[#14171A]">
              VITE_SUPABASE_ANON_KEY
            </code>
            <span
              className={`text-xs font-medium ${
                missingAnon ? 'text-red-800' : 'text-emerald-800'
              }`}
            >
              {missingAnon ? 'Missing' : 'Set'}
            </span>
          </div>
        </div>

        <div className="bg-[#F6F7F8] border border-[#E2E5E9] p-4 mb-6">
          <p className="text-xs font-medium text-[#14171A] mb-2">
            Example .env file
          </p>
          <pre className="font-mono text-xs text-[#343A40] overflow-x-auto leading-relaxed">
{`VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-public-key`}
          </pre>
        </div>

        <p className="text-xs text-[#5C646E] leading-relaxed">
          You can copy <code className="font-mono">.env.example</code> to{' '}
          <code className="font-mono">.env</code> and follow{' '}
          <code className="font-mono">SETUP.md</code> for step-by-step Supabase
          and Telegram bot setup instructions.
        </p>
      </div>
    </div>
  );
}
