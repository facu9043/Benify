"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { Icono, type FieldProps } from "./components";

export function PasswordInput({
  field,
  name,
  autoComplete,
  value,
  onChange,
}: {
  field: FieldProps;
  name: string;
  autoComplete: "current-password" | "new-password";
  value: string;
  onChange: (value: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input
        {...field}
        className="control pr-14"
        type={visible ? "text" : "password"}
        name={name}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
      />
      <button
        type="button"
        className="btn btn--icono absolute top-0.5 right-0.5 bg-transparent"
        aria-label={visible ? "Ocultar contraseña" : "Mostrar contraseña"}
        aria-pressed={visible}
        onClick={() => setVisible((v) => !v)}
      >
        <Icono icon={visible ? EyeOff : Eye} />
      </button>
    </div>
  );
}
