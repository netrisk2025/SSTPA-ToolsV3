import { useState, type FormEvent } from "react";
import { Button, cx, Input } from "../ui/Primitives";
import type { BackendStatus } from "./TopBar";

export interface LoginScreenProps {
  /** `bootstrap` creates the first RootAdmin account. */
  mode: "login" | "bootstrap";
  onLogin: (credentials: { userName: string; password: string }) => void;
  onBootstrap: (account: { userName: string; displayName: string; email: string; password: string }) => void;
  busy?: boolean;
  error?: string | null;
  backend?: BackendStatus;
  version?: string;
}

export function LoginScreen({ mode, onLogin, onBootstrap, busy, error, backend, version }: LoginScreenProps) {
  const [userName, setUserName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const bootstrap = mode === "bootstrap";
  const mismatch = bootstrap && confirmation !== "" && confirmation !== password;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy || mismatch) return;
    if (bootstrap) onBootstrap({ userName, displayName, email, password });
    else onLogin({ userName, password });
  };

  return (
    <main className="shell-login">
      <form className="shell-login-form" onSubmit={submit} aria-labelledby="login-title">
        <img src="/sstpa-app-icon-1024.png" alt="" width={72} height={72} />
        <h1 id="login-title">SSTPA Tools</h1>
        {bootstrap && <p className="shell-login-mode">Create RootAdmin</p>}
        <Input
          label="User name"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          required
          value={userName}
          onChange={(event) => setUserName(event.target.value)}
        />
        {bootstrap && (
          <>
            <Input label="Display name" name="name" autoComplete="name" required value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
            <Input label="Email" name="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </>
        )}
        <Input
          label="Password"
          name="password"
          type="password"
          autoComplete={bootstrap ? "new-password" : "current-password"}
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {bootstrap && (
          <Input
            label="Confirm password"
            name="confirm-password"
            type="password"
            autoComplete="new-password"
            required
            value={confirmation}
            error={mismatch ? "Passwords do not match" : null}
            onChange={(event) => setConfirmation(event.target.value)}
          />
        )}
        {error && (
          <p className="shell-login-error" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" size="lg" busy={busy} disabled={mismatch}>
          {bootstrap ? "Create Account" : "Sign In"}
        </Button>
      </form>
      <footer className="shell-login-footer">
        {backend && (
          <span className={cx("shell-backend", `shell-backend-${backend.state}`)} role="status">
            <span className="shell-backend-dot" aria-hidden="true" />
            {backend.address} · {backend.state.charAt(0).toUpperCase() + backend.state.slice(1)}
          </span>
        )}
        {version && <span className="ui-mono">{version}</span>}
      </footer>
    </main>
  );
}
