import { useEffect, useState } from 'react';
import type { Settings, ParsedProxy } from '../shared/types';
import { parseProxyLine } from '../shared/profit';

const DEFAULT_SETTINGS: Settings = {
  credentials: null,
  proxies: [],
  defaultFulfillment: 'FBA',
};

function Field({ label, value, onChange, type = 'text', placeholder = '' }: {
  label: string; value: string; onChange: (v: string) => void;
  type?: string; placeholder?: string;
}) {
  return (
    <div className="mb-3">
      <label className="block text-xs font-medium text-gray-700 mb-1">{label}</label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:border-blue-400"
      />
    </div>
  );
}

export function SettingsApp() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [proxyText, setProxyText] = useState('');
  const [saved, setSaved] = useState(false);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [refreshToken, setRefreshToken] = useState('');
  const [marketplaceId, setMarketplaceId] = useState('ATVPDKIKX0DER'); // US default
  const [awsAccessKeyId, setAwsAccessKeyId] = useState('');
  const [awsSecretAccessKey, setAwsSecretAccessKey] = useState('');
  const [awsRegion, setAwsRegion] = useState('us-east-1');

  useEffect(() => {
    chrome.runtime.sendMessage({ type: 'GET_SETTINGS' }, (res) => {
      if (!res?.ok) return;
      const s = res.data as Settings;
      setSettings(s);
      setClientId(s.credentials?.lwaClientId ?? '');
      setClientSecret(s.credentials?.lwaClientSecret ?? '');
      setRefreshToken(s.credentials?.lwaRefreshToken ?? '');
      setMarketplaceId(s.credentials?.marketplaceId ?? 'ATVPDKIKX0DER');
      setAwsAccessKeyId(s.credentials?.awsAccessKeyId ?? '');
      setAwsSecretAccessKey(s.credentials?.awsSecretAccessKey ?? '');
      setAwsRegion(s.credentials?.awsRegion ?? 'us-east-1');
      setProxyText(s.proxies.map((p) => `${p.host}:${p.port}:${p.user}:${p.pass}`).join('\n'));
    });
  }, []);

  function save() {
    const proxies: ParsedProxy[] = proxyText
      .split('\n')
      .map((line) => parseProxyLine(line))
      .filter((p): p is ParsedProxy => p !== null);

    const updated: Settings = {
      ...settings,
      credentials:
        clientId && clientSecret && refreshToken && awsAccessKeyId && awsSecretAccessKey
          ? {
              lwaClientId: clientId,
              lwaClientSecret: clientSecret,
              lwaRefreshToken: refreshToken,
              marketplaceId,
              awsAccessKeyId,
              awsSecretAccessKey,
              awsRegion,
            }
          : null,
      proxies,
    };

    chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings: updated }, () => {
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    });
  }

  return (
    <div className="max-w-lg mx-auto p-6">
      <div className="flex items-center gap-3 mb-6">
        <div className="w-8 h-8 bg-blue-600 rounded flex items-center justify-center text-white font-bold text-sm">Y</div>
        <h1 className="text-xl font-bold text-gray-800">YetiAIO Settings</h1>
      </div>

      {/* SP-API Credentials */}
      <div className="bg-white rounded-lg border border-gray-200 p-4 mb-4">
        <h2 className="text-sm font-semibold text-gray-800 mb-3">SP-API Credentials</h2>
        <p className="text-xs text-gray-500 mb-3">
          Enter your Amazon Selling Partner API credentials. Find these in your{' '}
          <strong>Seller Central → Apps &amp; Services → Develop Apps</strong>.
        </p>
        <Field label="Client ID" value={clientId} onChange={setClientId} placeholder="amzn1.application-oa2-client.xxx" />
        <Field label="Client Secret" value={clientSecret} onChange={setClientSecret} type="password" placeholder="••••••••" />
        <Field label="Refresh Token" value={refreshToken} onChange={setRefreshToken} type="password" placeholder="Atzr|xxx" />
        <Field label="Marketplace ID" value={marketplaceId} onChange={setMarketplaceId} placeholder="ATVPDKIKX0DER" />
        <p className="text-2xs text-gray-400 mb-3">US default: ATVPDKIKX0DER</p>

        <h3 className="text-sm font-semibold text-gray-800 mb-2">AWS Credentials (for SigV4)</h3>
        <Field label="AWS Access Key ID" value={awsAccessKeyId} onChange={setAwsAccessKeyId} placeholder="AKIAIOSFODNN7EXAMPLE" />
        <Field label="AWS Secret Access Key" value={awsSecretAccessKey} onChange={setAwsSecretAccessKey} type="password" placeholder="••••••••" />
        <Field label="AWS Region" value={awsRegion} onChange={setAwsRegion} placeholder="us-east-1" />
      </div>

      {/* Default Fulfillment */}
      <div className="bg-white rounded-lg border border-gray-200 p-4 mb-4">
        <h2 className="text-sm font-semibold text-gray-800 mb-2">Default Fulfilment Type</h2>
        <div className="flex gap-2">
          {(['FBA', 'FBM'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setSettings((s) => ({ ...s, defaultFulfillment: t }))}
              className={`px-4 py-1.5 rounded border text-sm ${
                settings.defaultFulfillment === t
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Proxies */}
      <div className="bg-white rounded-lg border border-gray-200 p-4 mb-4">
        <h2 className="text-sm font-semibold text-gray-800 mb-1">Proxies</h2>
        <p className="text-xs text-gray-500 mb-2">One per line: <code className="bg-gray-100 px-1 rounded">ip:port:username:password</code></p>
        <textarea
          value={proxyText}
          onChange={(e) => setProxyText(e.target.value)}
          rows={6}
          placeholder="89.42.173.0:60099:WoojiWashed:CrazyFNFpr0xy"
          className="w-full border border-gray-300 rounded px-2 py-1.5 text-xs font-mono focus:outline-none focus:border-blue-400 resize-none"
        />
        <p className="text-2xs text-gray-400 mt-1">
          {proxyText.split('\n').filter((l) => parseProxyLine(l)).length} valid proxies
        </p>
      </div>

      <button
        onClick={save}
        className="w-full bg-blue-600 text-white py-2 rounded-lg font-medium hover:bg-blue-700 transition-colors"
      >
        {saved ? '✓ Saved!' : 'Save Settings'}
      </button>
    </div>
  );
}
