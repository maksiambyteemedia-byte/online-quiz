"use client";

import type { UseFormRegisterReturn } from "react-hook-form";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useFieldId } from "@/hooks/use-field-id";
import type { BatchChoice } from "@/lib/groups/labels";

/** The batch list of the sign-up and sign-in forms. */
export function BatchSelect({
  batches,
  registration,
  error,
  description,
}: {
  batches: BatchChoice[];
  registration: UseFormRegisterReturn;
  error?: string;
  description?: string;
}) {
  const id = useFieldId()("batchId");
  const describedBy = [description && `${id}-description`, error && `${id}-error`]
    .filter(Boolean)
    .join(" ");
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>Batch</FieldLabel>
      <NativeSelect
        id={id}
        className="w-full"
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        {...registration}
      >
        <NativeSelectOption value="">Choose your batch</NativeSelectOption>
        {batches.map((b) => (
          <NativeSelectOption key={b.id} value={b.id}>
            {b.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      {description ? (
        <FieldDescription id={`${id}-description`}>{description}</FieldDescription>
      ) : null}
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </Field>
  );
}
