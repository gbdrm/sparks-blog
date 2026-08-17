"use client";
import { useSessionContext, useSupabaseClient } from "@supabase/auth-helpers-react";
import { useState } from "react";

export default function AuthBar() {
  const { session } = useSessionContext();
  const supabase = useSupabaseClient();
  const [email, setEmail] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const signIn = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!email.trim()) return;

    setStatus("Sending…");
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim() });
    setStatus(error ? error.message : "Check your email for a magic link.");
  };

  if (session) {
    return (
      <div className="flex items-center space-x-3">
        <div className="w-8 h-8 bg-gradient-to-r from-green-400 to-blue-500 rounded-full flex items-center justify-center">
          <span className="text-white text-sm font-medium">
            {session.user.email?.charAt(0).toUpperCase()}
          </span>
        </div>
        <span className="text-sm text-gray-600 hidden sm:block">{session.user.email}</span>
        <button
          onClick={() => supabase.auth.signOut()}
          className="text-gray-600 hover:text-gray-800 px-4 py-2 rounded-lg font-medium hover:bg-gray-100 transition-all duration-200"
        >
          Sign out
        </button>
      </div>
    );
  }

  if (!showForm) {
    return (
      <button
        onClick={() => setShowForm(true)}
        className="bg-gradient-to-r from-blue-500 to-purple-600 text-white px-6 py-3 rounded-lg font-medium hover:from-blue-600 hover:to-purple-700 transition-all duration-200 shadow-lg hover:shadow-xl transform hover:-translate-y-0.5"
      >
        Sign in
      </button>
    );
  }

  return (
    <form onSubmit={signIn} className="flex items-center space-x-2">
      <input
        type="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        placeholder="you@example.com"
        autoFocus
        className="px-3 py-2 rounded-lg border border-gray-200 text-sm text-gray-900 bg-gray-50 outline-none focus:ring-2 focus:ring-blue-500"
      />
      <button
        type="submit"
        className="bg-gradient-to-r from-blue-500 to-purple-600 text-white px-4 py-2 rounded-lg text-sm font-medium"
      >
        Send link
      </button>
      {status && <span className="text-xs text-gray-500 max-w-[12rem]">{status}</span>}
    </form>
  );
}
