import { useState } from "react";
import type { UserAccount } from "@/types/models";
import { api } from "@/api/client";
import { Button, Input, Modal } from "@/components/ui/Primitives";
import { useWorkspaceStore } from "@/store/useWorkspaceStore";
import { useAction } from "../assets/toolkit";
import { ErrorNotice } from "./shared";

const EMPTY = { userName: "", displayName: "", email: "", password: "" };

/** New account. An Admin account needs the signed-in administrator's password in a second step. */
export function NewAccountDialog({ role, onClose }: { role: "USER" | "ADMIN"; onClose: () => void }) {
  const [values, setValues] = useState(EMPTY);
  const [adminPassword, setAdminPassword] = useState("");
  const [step, setStep] = useState(1);
  const toast = useWorkspaceStore((s) => s.toast);
  const create = useAction(api.admin.createUser, (user) => {
    toast(`${user.userName} created`, "success");
    onClose();
  });
  const complete = Object.values(values).every((value) => value.trim());
  const last = role === "USER" || step === 2;
  const submit = () => {
    if (!complete) return;
    if (!last) setStep(2);
    else if (role === "USER" || adminPassword)
      create.mutate({
        userName: values.userName.trim(),
        displayName: values.displayName.trim(),
        email: values.email.trim(),
        password: values.password,
        role,
        ...(role === "ADMIN" && { adminPassword }),
      });
  };
  const input = (key: keyof typeof EMPTY, label: string, type = "text") => (
    <Input
      label={label}
      type={type}
      value={values[key]}
      autoComplete={type === "password" ? "new-password" : "off"}
      data-autofocus={key === "userName" || undefined}
      onChange={(event) => setValues({ ...values, [key]: event.target.value })}
    />
  );
  return (
    <Modal
      open
      size="sm"
      title={role === "USER" ? "New User" : "New Admin"}
      onClose={onClose}
      dismissible={!create.isPending}
      footer={
        <>
          <Button
            disabled={create.isPending}
            onClick={
              step === 2
                ? () => {
                    create.reset();
                    setStep(1);
                  }
                : onClose
            }
          >
            {step === 2 ? "Back" : "Cancel"}
          </Button>
          <Button variant="primary" busy={create.isPending} disabled={!complete || (step === 2 && !adminPassword)} onClick={submit}>
            {last ? "Create" : "Continue"}
          </Button>
        </>
      }
    >
      <form
        className="tk-stack"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {step === 1 ? (
          <>
            {input("userName", "User name")}
            {input("displayName", "Display name")}
            {input("email", "Email", "email")}
            {input("password", "Initial password", "password")}
          </>
        ) : (
          <>
            <p>
              Create Admin <strong>{values.userName}</strong>
            </p>
            <Input label="Your password" type="password" autoComplete="current-password" autoFocus value={adminPassword} onChange={(event) => setAdminPassword(event.target.value)} />
          </>
        )}
        <ErrorNotice error={create.error} />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

export function EditAccountDialog({ user, canRename, onClose, onSaved }: { user: UserAccount; canRename: boolean; onClose: () => void; onSaved: (user: UserAccount) => void }) {
  const [values, setValues] = useState({ newUserName: user.userName, displayName: user.displayName, email: user.email });
  const save = useAction(
    () => {
      const { newUserName, ...rest } = values;
      return api.admin.updateUser(user.userName, { ...rest, ...(canRename && newUserName !== user.userName && { newUserName: newUserName.trim() }) });
    },
    (saved) => onSaved(saved),
  );
  const ready = Object.values(values).every((value) => value.trim());
  return (
    <Modal
      open
      size="sm"
      title="Edit Account"
      onClose={onClose}
      dismissible={!save.isPending}
      footer={
        <>
          <Button disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" busy={save.isPending} disabled={!ready} onClick={() => save.mutate(undefined)}>
            Save
          </Button>
        </>
      }
    >
      <div className="tk-stack">
        <Input
          label="User name"
          value={values.newUserName}
          disabled={!canRename}
          hint={canRename ? undefined : "Root Admin only"}
          onChange={(event) => setValues({ ...values, newUserName: event.target.value })}
        />
        <Input label="Display name" value={values.displayName} onChange={(event) => setValues({ ...values, displayName: event.target.value })} />
        <Input label="Email" type="email" value={values.email} onChange={(event) => setValues({ ...values, email: event.target.value })} />
        <ErrorNotice error={save.error} />
      </div>
    </Modal>
  );
}

export function PasswordDialog({ userName, own, onClose }: { userName: string; own: boolean; onClose: () => void }) {
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [current, setCurrent] = useState("");
  const { toast, clearSession } = useWorkspaceStore.getState();
  const save = useAction(
    () => api.admin.updateUser(userName, { newPassword: password, ...(own && { adminPassword: current }) }),
    () => {
      toast(own ? "Password changed. Sign in again" : `Password reset for ${userName}`, "success");
      // The Backend ends every session signed in with the old password, including this one.
      if (own) clearSession();
      else onClose();
    },
  );
  const mismatch = repeat !== "" && repeat !== password;
  const ready = password !== "" && repeat === password && (!own || current !== "");
  return (
    <Modal
      open
      size="sm"
      title={own ? "Reset My Credentials" : `Reset Password for ${userName}`}
      onClose={onClose}
      dismissible={!save.isPending}
      footer={
        <>
          <Button disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" busy={save.isPending} disabled={!ready} onClick={() => save.mutate(undefined)}>
            Reset Password
          </Button>
        </>
      }
    >
      <div className="tk-stack">
        {own && <Input label="Current password" type="password" autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} />}
        <Input label="New password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
        <Input
          label="Repeat new password"
          type="password"
          autoComplete="new-password"
          value={repeat}
          error={mismatch ? "Passwords differ" : null}
          onChange={(event) => setRepeat(event.target.value)}
        />
        <ErrorNotice error={save.error} />
      </div>
    </Modal>
  );
}
