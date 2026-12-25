import { useState, type FormEvent, type ReactNode } from 'react';
import { useAuth } from '../AuthContext';
import { FormField } from './FormField';

const MIN_LENGTH = 10;
const MAX_BYTES = 72;

const validateNewPassword = (current: string, next: string, confirmation: string) => {
  if (next.length < MIN_LENGTH) return `Yeni şifre en az ${MIN_LENGTH} karakter olmalıdır.`;
  if (new TextEncoder().encode(next).length > MAX_BYTES) return 'Yeni şifre çok uzun. Daha kısa bir şifre seçin.';
  if (next === current) return 'Yeni şifre mevcut şifreden farklı olmalıdır.';
  if (next !== confirmation) return 'Yeni şifreler birbiriyle eşleşmiyor.';
  return '';
};

type Props = {
  onChanged?: () => void;
  renderActions: (submitting: boolean) => ReactNode;
};

export function PasswordChangeForm({ onChanged, renderActions }: Props) {
  const { user, changePassword } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    const problem = validateNewPassword(current, next, confirmation);
    setError(problem);
    if (problem) return;
    setSubmitting(true);
    try {
      await changePassword(current, next);
      onChanged?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Şifre değiştirilemedi.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="password-change-form" onSubmit={submit} aria-busy={submitting}>
      {/* Parola yöneticilerinin kaydı doğru hesapla eşleştirmesi içindir. */}
      <input type="text" autoComplete="username" value={user?.employee_id ?? ''} readOnly hidden />
      <FormField controlId="current-password" label="Mevcut şifre">
        <input id="current-password" className="form-control" type="password" autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} maxLength={200} required />
      </FormField>
      <FormField controlId="new-password" label="Yeni şifre" hint={`En az ${MIN_LENGTH} karakter kullanın.`}>
        <input id="new-password" className="form-control" type="password" autoComplete="new-password" value={next} onChange={(event) => setNext(event.target.value)} aria-describedby="new-password-hint" required />
      </FormField>
      <FormField controlId="confirm-password" label="Yeni şifre (tekrar)">
        <input id="confirm-password" className="form-control" type="password" autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} required />
      </FormField>
      {error && <div className="password-change-error" role="alert">{error}</div>}
      {renderActions(submitting)}
    </form>
  );
}
