"use client";

import * as React from "react";
import { Button } from "./button";
import { Input } from "./input";
import { Modal } from "./modal";
import { Select, Textarea } from "./select";
import { errorText } from "@/lib/client-api";

export type FormValues = Record<string, string>;

export interface FormField {
  name: string;
  label: string;
  type?: "text" | "number" | "date" | "email" | "password" | "textarea" | "select" | "checkbox";
  options?: Array<{ value: string; label: string }>;
  required?: boolean;
  min?: number;
  placeholder?: string;
  hint?: string;
  /** Takes the whole row instead of half of it. */
  wide?: boolean;
}

interface FormDialogProps {
  title: string;
  description?: string;
  fields: FormField[] | ((values: FormValues) => FormField[]);
  initial?: FormValues;
  submitLabel?: string;
  /** Lets one field fill in others, such as the rate of the chosen currency. */
  onFieldChange?: (values: FormValues, name: string) => FormValues;
  /** Throws to keep the dialog open and show the message. The key is the same for every retry. */
  onSubmit: (values: FormValues, idempotencyKey: string) => Promise<void>;
  onClose: () => void;
  children?: React.ReactNode;
}

/** Mount it to open it: each opening starts with fresh values. Checkbox values are "true" or "". */
export function FormDialog({
  title,
  description,
  fields,
  initial = {},
  submitLabel = "Lưu",
  onFieldChange,
  onSubmit,
  onClose,
  children,
}: FormDialogProps) {
  const [values, setValues] = React.useState<FormValues>(initial);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [key] = React.useState(
    // randomUUID only exists on https and localhost pages.
    () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  const formId = React.useId();
  const list = typeof fields === "function" ? fields(values) : fields;

  function change(name: string, value: string) {
    setValues((prev) => {
      const next = { ...prev, [name]: value };
      return onFieldChange ? onFieldChange(next, name) : next;
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError(null);
    setSaving(true);
    try {
      await onSubmit(values, key);
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={saving ? () => undefined : onClose}
      title={title}
      description={description}
      size={list.length > 5 ? "lg" : "md"}
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {list.map((f) => {
            const id = `${formId}-${f.name}`;
            const common = { id, required: f.required, placeholder: f.placeholder };
            const value = values[f.name] ?? "";
            const onChange = (
              e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
            ) => change(f.name, e.target.value);
            if (f.type === "checkbox") {
              return (
                <label key={f.name} htmlFor={id} className="flex items-center gap-2 text-xs sm:col-span-2">
                  <input
                    id={id}
                    type="checkbox"
                    checked={value === "true"}
                    onChange={(e) => change(f.name, e.target.checked ? "true" : "")}
                  />
                  {f.label}
                </label>
              );
            }
            return (
              <div key={f.name} className={f.wide || f.type === "textarea" ? "sm:col-span-2" : ""}>
                <label htmlFor={id} className="mb-1 block text-xs font-medium">
                  {f.label}
                  {f.required ? " *" : ""}
                </label>
                {f.type === "select" ? (
                  <Select {...common} value={value} onChange={onChange}>
                    {f.options?.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                ) : f.type === "textarea" ? (
                  <Textarea {...common} value={value} onChange={onChange} />
                ) : (
                  <Input
                    {...common}
                    type={f.type ?? "text"}
                    min={f.type === "number" ? (f.min ?? 0) : undefined}
                    step={f.type === "number" ? "any" : undefined}
                    autoComplete={f.type === "password" ? "new-password" : "off"}
                    value={value}
                    onChange={onChange}
                  />
                )}
                {f.hint && <p className="mt-1 text-[11px] text-muted-foreground">{f.hint}</p>}
              </div>
            );
          })}
        </div>
        {children}
        {error && (
          <div
            role="alert"
            className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
          >
            {error}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Hủy
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "Đang lưu..." : submitLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
