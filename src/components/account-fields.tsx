export function NameField() {
  return (
    <label className="block font-medium">
      Your name
      <input className="field" name="name" autoComplete="name" required maxLength={80} />
    </label>
  );
}

export function NewPasswordField({ label = "New password" }: { label?: string }) {
  return (
    <label className="block font-medium">
      {label}
      <input className="field" name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={200} />
      <span className="mt-1 block text-sm font-normal text-muted">At least 10 characters.</span>
    </label>
  );
}

export function SetupCodeField() {
  return (
    <label className="block font-medium">
      Setup code
      <input className="field" name="setupCode" type="password" autoComplete="off" required />
      <span className="mt-1 block text-sm font-normal text-muted">The private SETUP_CODE chosen when this copy was installed.</span>
    </label>
  );
}
