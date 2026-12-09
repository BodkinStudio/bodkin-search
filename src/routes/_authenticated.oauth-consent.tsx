import { createFileRoute } from "@tanstack/react-router";
import { Check, Database, KeyRound, User } from "lucide-react";
import { useEffect, useState } from "react";
import { useSession } from "@/lib/auth-client";
import { captureClientEvent } from "@/client/lib/posthog";

export const Route = createFileRoute("/_authenticated/oauth-consent")({
  component: OAuthConsentPage,
});

const SCOPES = [
  {
    icon: Database,
    label: "Read your Bodkin Search data",
    description: "Projects, keyword reports, and audit results.",
  },
  {
    icon: KeyRound,
    label: "Act on your behalf via MCP",
    description: "Run tools and write results back to your workspace.",
  },
];

const BLOCKED_REDIRECT_PROTOCOLS = new Set([
  "javascript:",
  "data:",
  "vbscript:",
  "blob:",
  "file:",
]);

function OAuthConsentPage() {
  const { data: session } = useSession();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [appRedirectUrl, setAppRedirectUrl] = useState<string | null>(null);

  const userEmail = session?.user?.email ?? null;

  useEffect(() => {
    captureClientEvent("mcp:consent_viewed");
  }, []);

  async function respond(accept: boolean) {
    setError(null);
    setIsSubmitting(true);
    if (!accept) {
      captureClientEvent("mcp:consent_denied");
    }

    const response = await fetch("/api/oauth/consent", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        accept,
        query: window.location.search,
      }),
    });
    const data: {
      redirectTo?: string;
      error?: string;
    } = await response.json();

    if (!response.ok) {
      setError(data.error ?? "Unable to complete authorization.");
      setIsSubmitting(false);
      return;
    }

    if (data.redirectTo) {
      // Parse once so leading whitespace or odd casing can't slip a
      // script-capable scheme past the check. The OAuth provider validates
      // redirect schemes too; this keeps the page safe on its own.
      let target: URL;
      try {
        target = new URL(data.redirectTo, window.location.origin);
      } catch {
        setError("Authorization returned an invalid redirect URL.");
        setIsSubmitting(false);
        return;
      }
      if (BLOCKED_REDIRECT_PROTOCOLS.has(target.protocol)) {
        setError("Authorization returned a redirect this page won't open.");
        setIsSubmitting(false);
        return;
      }
      window.location.assign(target.href);
      // An app link like claude:// hands off to the desktop app and leaves this
      // page in place, so offer a link in case the handoff was missed
      // (upstream #1060).
      if (target.protocol !== "http:" && target.protocol !== "https:") {
        setAppRedirectUrl(target.href);
      }
      return;
    }

    setError("Authorization response did not include a redirect URL.");
    setIsSubmitting(false);
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-base-300 bg-base-100 p-8 shadow-sm">
      <div className="flex flex-col items-center text-center">
        <img
          src="/transparent-logo.png"
          alt="Bodkin Search"
          className="size-10 rounded-lg"
        />
        <h1 className="mt-5 text-xl font-semibold">Authorize MCP access</h1>
        <p className="mt-2 text-sm text-base-content/70">
          An MCP client is requesting access to your Bodkin Search workspace.
        </p>
      </div>

      {userEmail ? (
        <div className="mt-6 flex items-center gap-3 rounded-lg border border-base-300 bg-base-200/50 px-3 py-2 text-sm">
          <div className="flex size-7 items-center justify-center rounded-full bg-base-300">
            <User className="size-4" />
          </div>
          <div className="flex-1">
            <div className="text-xs text-base-content/60">Signed in as</div>
            <div className="font-medium">{userEmail}</div>
          </div>
        </div>
      ) : null}

      <div className="mt-6">
        <div className="text-xs font-medium uppercase tracking-wide text-base-content/60">
          This will allow it to
        </div>
        <ul className="mt-3 space-y-3">
          {SCOPES.map((scope) => (
            <li key={scope.label} className="flex gap-3">
              <Check className="mt-0.5 size-4 shrink-0 text-primary" />
              <div>
                <div className="text-sm font-medium">{scope.label}</div>
                <div className="text-xs text-base-content/60">
                  {scope.description}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>

      {error ? (
        <div className="mt-6 rounded-lg border border-error/30 bg-error/10 px-3 py-2 text-sm text-error">
          {error}
        </div>
      ) : null}

      {appRedirectUrl ? (
        <div className="mt-8 text-center">
          <p className="text-sm text-base-content/70">
            Opening your app... Didn&apos;t open?
          </p>
          <a href={appRedirectUrl} className="btn btn-primary mt-3 w-full">
            Open app
          </a>
        </div>
      ) : (
        <div className="mt-8 flex gap-2">
          <button
            type="button"
            className="btn btn-ghost flex-1"
            disabled={isSubmitting}
            onClick={() => void respond(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary flex-1"
            disabled={isSubmitting}
            onClick={() => void respond(true)}
          >
            {isSubmitting ? "Authorizing..." : "Authorize"}
          </button>
        </div>
      )}

      <p className="mt-6 text-center text-xs text-base-content/50">
        You can revoke access at any time in Settings.
      </p>
    </div>
  );
}
