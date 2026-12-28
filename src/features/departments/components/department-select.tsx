"use client";

import type { UseFormRegisterReturn } from "react-hook-form";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useFieldId } from "@/hooks/use-field-id";
import type { DepartmentOption } from "../queries";

export function DepartmentSelect({
  departments,
  registration,
  error,
}: {
  departments: DepartmentOption[];
  registration: UseFormRegisterReturn;
  error?: string;
}) {
  const id = useFieldId()("departmentId");
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>Department</FieldLabel>
      <NativeSelect
        id={id}
        className="w-full"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        {...registration}
      >
        <NativeSelectOption value="">Choose your department</NativeSelectOption>
        {departments.map((d) => (
          <NativeSelectOption key={d.id} value={d.id}>
            {d.name}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </Field>
  );
}
