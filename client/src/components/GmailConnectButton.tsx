import { useState, useEffect } from 'react';
import { getEmailAccount, getGmailAuthUrl, disconnectEmail } from '../lib/integrations-api';

export function GmailConnectButton({ returnTo }: { returnTo?: string }) {
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState<string>('');
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    checkConnection();
  }, []);

  async function checkConnection() {
    try {
      const result = await getEmailAccount();
      setConnected(result.connected);
      if (result.account) {
        setEmail(result.account.email);
      }
    } catch (error) {
      console.error('Failed to check email connection:', error);
    } finally {
      setLoading(false);
    }
  }

  async function handleConnect() {
    try {
      setConnecting(true);
      const { authUrl } = await getGmailAuthUrl(returnTo);
      window.location.href = authUrl;
    } catch (error) {
      console.error('Failed to connect Gmail:', error);
      alert('Failed to connect Gmail. Please try again.');
      setConnecting(false);
    }
  }

  async function handleDisconnect() {
    if (!confirm('Are you sure you want to disconnect your Gmail account?')) {
      return;
    }

    try {
      await disconnectEmail();
      setConnected(false);
      setEmail('');
      alert('Gmail disconnected successfully');
    } catch (error) {
      console.error('Failed to disconnect Gmail:', error);
      alert('Failed to disconnect Gmail. Please try again.');
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-neutral-600">
        <div className="w-4 h-4 border-2 border-neutral-300 border-t-neutral-600 rounded-full animate-spin"></div>
        Checking connection...
      </div>
    );
  }

  if (connected) {
    return (
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 bg-emerald-500 rounded-full"></div>
          <span className="text-sm text-neutral-700">Connected: {email}</span>
        </div>
        <button
          onClick={handleDisconnect}
          className="px-3 py-1 text-sm text-rose-600 hover:text-rose-700 hover:bg-rose-50 rounded transition-colors"
        >
          Disconnect
        </button>
      </div>
    );
  }

  return (
    <button
      onClick={handleConnect}
      disabled={connecting}
      className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-neutral-900 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-neutral-800 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50"
    >
      {connecting ? (
        <>
          <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
          Connecting...
        </>
      ) : (
        <>
          <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
          </svg>
          Connect Gmail
        </>
      )}
    </button>
  );
}

export default GmailConnectButton;
