"use client";

import { Dialog } from "radix-ui";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import type {
  AddCompanyProps,
  Company,
  EditCompanyProps,
  FieldErrors,
  ProfileInput,
  WorkspaceError,
  WorkspaceResult,
} from "../../workspace/contract";
import { profileInputSchema } from "../../workspace/profile-validation";
import styles from "./ProfileForms.module.css";

type Draft = Record<keyof ProfileInput, string>;

const fields = [
  { key: "name", label: "Company name", type: "text", autoComplete: "organization" },
  { key: "contactName", label: "Full name", type: "text", autoComplete: "name" },
  { key: "email", label: "Email", type: "email", autoComplete: "email" },
  { key: "phone", label: "Phone number", type: "tel", autoComplete: "tel" },
] as const;

function toDraft({ name, contactName, email, phone }: ProfileInput): Draft {
  return { name, contactName, email: email ?? "", phone: phone ?? "" };
}

function saveError(error: WorkspaceError): string {
  switch (error.code) {
    case "INVALID_FIELDS":
      return "The submitted details could not be saved. Review them and try again.";
    case "SIGN_IN_REQUIRED":
      return "Sign in again to save these details.";
    case "ACCESS_DENIED":
      return "This account cannot save details in this workspace.";
    case "COMPANY_NOT_FOUND":
      return "This company is no longer available.";
    default:
      return "The save could not be confirmed. Try again.";
  }
}

async function request(run: () => Promise<WorkspaceResult>): Promise<WorkspaceResult> {
  try {
    return await run();
  } catch {
    return { ok: false, error: { code: "WORKSPACE_UNAVAILABLE" } };
  }
}

type ProfileFormProps = {
  idPrefix: string;
  draft: Draft;
  update: (field: keyof Draft, value: string) => void;
  save: (profile: ProfileInput) => Promise<FieldErrors | undefined>;
  busy: boolean;
  canSave?: boolean;
  children: ReactNode;
};

function ProfileForm({
  idPrefix, draft, update, save, busy, canSave = true, children,
}: ProfileFormProps) {
  const inputs = useRef<Partial<Record<keyof Draft, HTMLInputElement>>>({});
  const submitting = useRef(false);
  const [errors, setErrors] = useState<FieldErrors>({});

  useEffect(() => {
    const firstInvalid = fields.find(({ key }) => errors[key]);
    if (firstInvalid) inputs.current[firstInvalid.key]?.focus();
  }, [errors]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || busy || !canSave) return;

    const parsed = profileInputSchema.safeParse(draft);
    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const { key } of fields) {
        const issue = parsed.error.issues.find(({ path }) => path[0] === key);
        if (issue) nextErrors[key] = issue.message;
      }
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    submitting.current = true;
    try {
      const serverErrors = await save(parsed.data);
      if (serverErrors) setErrors({ ...serverErrors });
    } finally {
      submitting.current = false;
    }
  }

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate>
      <fieldset className={styles.fields} disabled={busy}>
        {fields.map(({ key, label, type, autoComplete }) => {
          const inputId = `${idPrefix}-${key}`;
          const message = errors[key];
          return (
            <div className={styles.field} key={key}>
              <label htmlFor={inputId}>{label}</label>
              <input
                id={inputId}
                ref={(node) => { if (node) inputs.current[key] = node; }}
                type={type}
                autoComplete={autoComplete}
                required={key === "name" || key === "contactName"}
                value={draft[key]}
                onChange={(event) => update(key, event.target.value)}
                aria-invalid={message ? true : undefined}
                aria-describedby={message ? `${inputId}-error` : undefined}
              />
              {message && <p id={`${inputId}-error`} className={styles.error}>{message}</p>}
            </div>
          );
        })}
      </fieldset>
      {children}
    </form>
  );
}

export function AddCompany({ create }: AddCompanyProps) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmation, setConfirmation] = useState("");

  return (
    <div>
      <Dialog.Root open={open} onOpenChange={(nextOpen) => {
        if (saving) return;
        if (nextOpen) setConfirmation("");
        setOpen(nextOpen);
      }}>
        <Dialog.Trigger className={styles.primary} type="button">Add company</Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className={styles.overlay} />
          <Dialog.Content
            className={styles.dialog}
            onEscapeKeyDown={(event) => { if (saving) event.preventDefault(); }}
            onInteractOutside={(event) => event.preventDefault()}
          >
            <Dialog.Title className={styles.title}>Add company</Dialog.Title>
            <Dialog.Description className={styles.note}>Details are saved to this workspace.</Dialog.Description>
            <AddForm
              create={create}
              saving={saving}
              setSaving={setSaving}
              confirmed={() => {
                setOpen(false);
                setConfirmation("Company added.");
              }}
            />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <p className={styles.status} role="status">{confirmation}</p>
    </div>
  );
}

function AddForm({
  create, saving, setSaving, confirmed,
}: AddCompanyProps & {
  saving: boolean;
  setSaving: (saving: boolean) => void;
  confirmed: () => void;
}) {
  const [draft, setDraft] = useState<Draft>({ name: "", contactName: "", email: "", phone: "" });
  const [error, setError] = useState("");
  const creationId = useRef<string>(null);

  async function save(profile: ProfileInput) {
    setError("");
    setSaving(true);
    const result = await request(() => create((creationId.current ??= crypto.randomUUID()), profile));
    setSaving(false);

    if (result.ok) {
      confirmed();
      return;
    }
    const fieldErrors = result.error.fields;
    if (!fieldErrors || !fields.some(({ key }) => fieldErrors[key])) {
      setError(saveError(result.error));
    }
    return fieldErrors;
  }

  return (
    <ProfileForm
      idPrefix="new-company"
      draft={draft}
      update={(field, value) => setDraft((current) => ({ ...current, [field]: value }))}
      save={save}
      busy={saving}
    >
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.actions}>
        <Dialog.Close className={styles.secondary} type="button" disabled={saving}>Cancel</Dialog.Close>
        <button className={styles.primary} type="submit" disabled={saving}>
          {saving ? "Saving…" : "Add company"}
        </button>
      </div>
    </ProfileForm>
  );
}

export function EditCompany(props: EditCompanyProps) {
  return <CompanyEditor key={props.company.id} {...props} />;
}

function CompanyEditor({ company, edit, read }: EditCompanyProps) {
  const [dirty, setDirty] = useState<{ values: Draft; version: number } | null>(null);
  const [confirmed, setConfirmed] = useState<Company | null>(null);
  const [pending, setPending] = useState<"save" | "reload" | null>(null);
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const latest = confirmed && confirmed.version > company.version ? confirmed : company;
  const values = dirty?.values ?? toDraft(latest);
  const version = dirty?.version ?? latest.version;
  const stale = conflict || version < latest.version;

  async function save(profile: ProfileInput) {
    setError("");
    setStatus("");
    setPending("save");
    const result = await request(() => edit(company.id, version, profile));
    setPending(null);

    if (result.ok) {
      const saved = result.snapshot.companies.find(({ id }) => id === company.id);
      if (saved) {
        setConfirmed(saved);
        setDirty(null);
        setStatus("Details saved.");
      } else {
        setError("The save could not be confirmed. Try again.");
      }
      return;
    }

    if (result.error.code === "STALE_PROFILE") {
      setConflict(true);
      return;
    }

    const fieldErrors = result.error.fields;
    if (!fieldErrors || !fields.some(({ key }) => fieldErrors[key])) {
      setError(saveError(result.error));
    }
    return fieldErrors;
  }

  async function reload() {
    setPending("reload");
    setError("");
    setStatus("");
    const result = await request(read);
    setPending(null);
    const loaded = result.ok && result.snapshot.companies.find(({ id }) => id === company.id);
    if (!loaded) {
      setError("The latest profile could not be loaded. Try again.");
      return;
    }

    setConfirmed(loaded);
    setDirty(null);
    setConflict(false);
    setStatus("Latest profile loaded.");
  }

  return (
    <ProfileForm
      idPrefix={`company-${encodeURIComponent(company.id)}`}
      draft={values}
      update={(field, value) => {
        setStatus("");
        setDirty({ values: { ...values, [field]: value }, version });
      }}
      save={save}
      busy={pending !== null}
      canSave={!stale}
    >
      {stale && (
        <div className={styles.conflict}>
          <p role="alert">This profile changed. Reloading will replace your unsaved details.</p>
          <button className={styles.secondary} type="button" disabled={pending !== null} onClick={reload}>
            {pending === "reload" ? "Reloading…" : "Reload latest profile"}
          </button>
        </div>
      )}
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.actions}>
        <button className={styles.primary} type="submit" disabled={pending !== null || stale}>
          {pending === "save" ? "Saving…" : "Save details"}
        </button>
      </div>
      <div>
        <p className={styles.note}>Details are saved to this workspace.</p>
        <p className={styles.status} role="status">{status}</p>
      </div>
    </ProfileForm>
  );
}
