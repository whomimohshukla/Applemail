import { useState, useEffect } from 'react';
import { getEmailAccount, getGmailAuthUrl, disconnectEmail } from '../lib/integrations-api';
import { GmailIcon } from './Icons.js';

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
      alert(error instanceof Error ? error.message : 'Failed to connect Gmail. Please try again.');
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
          <GmailIcon className="size-4" />
          <div className="h-2 w-2 rounded-full bg-emerald-600" />
          <span className="text-sm text-neutral-800">Connected: {email}</span>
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
      className="btn-primary btn-sm"
    >
      {connecting ? (
        <>
          <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
          Connecting...
        </>
      ) : (
        <>
          <GmailIcon className="size-5" />
          Connect Gmail
        </>
      )}
    </button>
  );
}

export default GmailConnectButton;
