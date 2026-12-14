import { useState, useEffect } from 'react';
import { getEmailAccount, getGmailAuthUrl, disconnectEmail } from '../lib/integrations-api';
import { GmailIcon } from './Icons.js';
import { ConfirmDialog } from './ConfirmDialog.js';
import { toast } from '../lib/feedback.js';

export function GmailConnectButton({ returnTo }: { returnTo?: string }) {
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState<string>('');
  const [connecting, setConnecting] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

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
      toast.error('Could not check your Gmail connection. Please try again.');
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
      toast.error(error instanceof Error ? error.message : 'Failed to connect Gmail. Please try again.');
      setConnecting(false);
    }
  }

  async function handleDisconnect() {
    setDisconnectOpen(false);
    setDisconnecting(true);
    try {
      await disconnectEmail();
      setConnected(false);
      setEmail('');
      toast.success('Gmail disconnected.');
    } catch (error) {
      console.error('Failed to disconnect Gmail:', error);
      toast.error('Failed to disconnect Gmail. Please try again.');
    } finally {
      setDisconnecting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-neutral-600" role="status">
        Checking connection…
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
          type="button"
          onClick={() => setDisconnectOpen(true)}
          disabled={disconnecting}
          className="rounded px-3 py-1 text-sm text-rose-600 transition-colors hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
        >
          {disconnecting ? "Disconnecting…" : "Disconnect"}
        </button>
        <ConfirmDialog
          open={disconnectOpen}
          tone="danger"
          title="Disconnect Gmail?"
          description="Campaigns and direct sends will stop until you connect a Gmail account again. Emails already sent stay in your Sent history."
          confirmLabel="Disconnect Gmail"
          busy={disconnecting}
          onConfirm={() => void handleDisconnect()}
          onCancel={() => setDisconnectOpen(false)}
        />
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={handleConnect}
      disabled={connecting}
      aria-busy={connecting}
      className="btn-primary btn-sm"
    >
      <GmailIcon className="size-5" />
      {connecting ? "Connecting…" : "Connect Gmail"}
    </button>
  );
}

export default GmailConnectButton;
